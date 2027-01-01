// What the intro says, stop by stop, and what's on the phone while it says it.
// The screens are pictures of Mesh drawn by design/intro (one `shoot` remakes
// them all); a step's `at` is where its number sits on the picture, which is
// 300 x 650. Everything here is how Mesh really works: if a rule changes in
// the app, change it here too.
import lock from "./screens/lock.webp";
import camera from "./screens/camera.webp";
import developed from "./screens/developed.webp";
import home from "./screens/home.webp";
import flicks from "./screens/flicks.webp";
import news from "./screens/news.webp";
import circles from "./screens/circles.webp";
import gatherings from "./screens/gatherings.webp";
import messages from "./screens/messages.webp";
import brick from "./screens/brick.webp";

export const PICTURES = { lock, camera, developed, home, flicks, news, circles, gatherings, messages, brick };

// The axle leans the way the phone's own diagonal does, bottom left to top right.
const LEAN = (62 * Math.PI) / 180;
export const ALONG = [Math.cos(LEAN), Math.sin(LEAN)];

const BLACK = "#09090b", WHITE = "#f4f4f5";

// `tilt` is how the phone stands at a stop, in degrees: turned to the side,
// tipped back, and leaning over.

export const STOPS = [
  { id: "hello", page: BLACK, ink: WHITE, screens: ["lock"], tilt: [28, -10, -16] },
  {
    id: "rolls", name: "Rolls", line: "One camera for the whole night.",
    page: "#ff8c1a", ink: "#160a00", screens: ["camera", "developed"], tilt: [-19, 5, 0],
    steps: [
      { says: "Start a roll and send mates the link.", at: [309, 63] },
      { says: "Everyone gets 27 shots. No previews.", at: [-9, 470] },
      { says: "At 9 the next morning, it develops.", at: [309, 92], screen: 1 },
    ],
  },
  {
    id: "home", name: "Home", line: "Just the people you follow.",
    page: "#7c3aed", ink: "#ffffff", screens: ["home"], tilt: [18, 4, 0],
    steps: [
      { says: "Their posts, newest first.", at: [-9, 104] },
      { says: "Like, reply, share or save for later.", at: [309, 384] },
      { says: "Seen it all? Mesh says so, and stops.", at: [-9, 492] },
    ],
  },
  {
    id: "flicks", name: "Flicks", line: "Short videos, picked in the open.",
    page: "#f075d6", ink: "#1d0318", screens: ["flicks"], tilt: [-18, 5, 0],
    steps: [
      { says: "Picked on saves, sends and reposts.", at: [309, 316] },
      { says: "How long you watch never counts.", at: [-9, 612] },
      { says: "Tap the dots to see why you got it.", at: [309, 414] },
    ],
  },
  {
    id: "news", name: "News", line: "From journalists whose ID we check.",
    page: "#e6e7ea", ink: "#0b0b0d", screens: ["news"], tilt: [18, 4, 0],
    steps: [
      { says: "See their outlet and any party ties.", at: [309, 254] },
      { says: "Read it in 60 seconds, or in full.", at: [309, 384] },
      { says: "Sources listed. Corrections stay up.", at: [-9, 312] },
    ],
  },
  {
    id: "circles", name: "Circles", line: "Groups for whatever you're into.",
    page: "#17b8a2", ink: "#00160f", screens: ["circles"], tilt: [-18, 5, 0],
    steps: [
      { says: "Start one, and set your own rules.", at: [-9, 292] },
      { says: "Talk, share guides and plan things.", at: [309, 428] },
      { says: "Open to anyone, or ask to join.", at: [309, 216] },
    ],
  },
  {
    id: "gatherings", name: "Gatherings", line: "The bit where you leave the house.",
    page: "#ffc933", ink: "#1a1200", screens: ["gatherings"], tilt: [18, 4, 0],
    steps: [
      { says: "Post a time and a place.", at: [309, 128] },
      { says: "See which friends are going first.", at: [309, 196] },
      { says: "Add a roll so everyone has a camera.", at: [309, 356] },
    ],
  },
  {
    id: "messages", name: "Messages", line: "Chats and calls. Strangers ask first.",
    page: "#2b62f2", ink: "#ffffff", screens: ["messages"], tilt: [-18, 5, 0],
    steps: [
      { says: "One friend, or the whole group.", at: [-9, 63] },
      { says: "Photos, GIFs and voice messages.", at: [252, 418] },
      { says: "Voice and video calls.", at: [309, 63] },
    ],
  },
  {
    id: "brick", name: "Brick mode", line: "It stops when you said it would.",
    page: "#b23f2a", ink: "#ffffff", screens: ["brick"], tilt: [18, 4, 0],
    steps: [
      { says: "Set daily limits for Home and Flicks.", at: [309, 236] },
      { says: "Time's up? Locked until midnight.", at: [70, 354] },
      { says: "No ignore button. Messages still work.", at: [309, 414] },
    ],
  },
  { id: "bored", page: BLACK, ink: WHITE, screens: ["brick"], tilt: [16, -6, -8], back: true },
];
