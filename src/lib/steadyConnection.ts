// Keeps Firestore from restarting its connection for nothing.
//
// Firestore drops its connection and makes a new one each time it's told of a
// sign-in or bot check token, so anything loading starts again and anything
// being saved is sent twice (lib/saves.ts). And it's told of tokens it has
// already: checking a sign-in is still good, a few seconds after Mesh opens
// and just as people start tapping, counts. So it's only told of a new one,
// and not in the middle of a save.
import type { FirebaseApp } from "firebase/app";
import type { Auth } from "firebase/auth";
import { afterSaves } from "@/lib/saves";

type Token = string | null;
interface SignIn { addAuthTokenListener(tell: (token: Token) => void): void }
interface BotCheck { addTokenListener(tell: (result: unknown) => void): void }
interface Inside {
  container: { getProvider(name: string): { onInit<T>(ready: (part: T) => void): void } };
}

/** To be called once `auth` is made, before anything uses Firestore. (If Firebase changes inside, it restarts as it always did.) */
export function steadyConnection(app: FirebaseApp, auth: Auth): void {
  try {
    const { container } = app as FirebaseApp & Inside;
    container.getProvider("auth-internal").onInit((signIn: SignIn) => {
      const listen = signIn.addAuthTokenListener.bind(signIn);
      signIn.addAuthTokenListener = (tell) => {
        let last: { token: Token; uid?: string } | undefined;
        listen((token) => {
          const uid = auth.currentUser?.uid;
          const sameAccount = last && last.uid === uid;
          if (sameAccount && last?.token === token) return;
          last = { token, uid };
          if (sameAccount) afterSaves(() => tell(token));
          else tell(token);
        });
      };
    });
    container.getProvider("app-check-internal").onInit((botCheck: BotCheck) => {
      const listen = botCheck.addTokenListener.bind(botCheck);
      botCheck.addTokenListener = (tell) => listen((result) => afterSaves(() => tell(result)));
    });
  } catch { /* Firebase has changed inside */ }
}
