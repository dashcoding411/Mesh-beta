import { useEffect } from "react";
import { navigate, useLocation } from "@/lib/router";
import { NewsHome } from "./NewsHome";
import { NewsStory } from "./NewsStory";
import Newsroom from "./Newsroom";
import StoryEditor from "./StoryEditor";

export default function News({ storyId, view }) {
  const loc = useLocation();
  const legacy = loc.query.get("story");
  // Legacy /news?story=id links.
  useEffect(() => {
    if (legacy && !storyId) navigate(`/news/${encodeURIComponent(legacy)}`, { replace: true });
  }, [legacy, storyId]);
  if (view === "desk") return <Newsroom />;
  if (view === "write") return <StoryEditor key={storyId} id={storyId} />;
  return storyId ? <NewsStory id={storyId} /> : <NewsHome />;
}
