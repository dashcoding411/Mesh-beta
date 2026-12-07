import {
  Music, Trophy, Dumbbell, Gamepad2, Palette, Film, BookOpen, Cpu, FlaskConical, UtensilsCrossed, Plane, Shirt,
  HeartPulse, Leaf, PawPrint, Camera, Laugh, GraduationCap, Briefcase, Car, Mic, Sprout, MapPin, Globe2, Landmark,
} from "lucide-react";

// Interests shared by profiles, posts, circles and feed filters. Sensitive
// categories (religion, politics, health, sexuality) are deliberately
// excluded; news topics are separate and do include politics.
// Ids are duplicated in firestore.rules (validTopics).
export const INTERESTS = [
  { id: "music", label: "Music", icon: Music },
  { id: "sport", label: "Sport", icon: Trophy },
  { id: "fitness", label: "Fitness", icon: Dumbbell },
  { id: "gaming", label: "Gaming", icon: Gamepad2 },
  { id: "art", label: "Art & design", icon: Palette },
  { id: "film", label: "Film & TV", icon: Film },
  { id: "books", label: "Books", icon: BookOpen },
  { id: "tech", label: "Tech", icon: Cpu },
  { id: "science", label: "Science", icon: FlaskConical },
  { id: "food", label: "Food", icon: UtensilsCrossed },
  { id: "travel", label: "Travel", icon: Plane },
  { id: "fashion", label: "Fashion", icon: Shirt },
  { id: "wellbeing", label: "Wellbeing", icon: HeartPulse },
  { id: "nature", label: "Nature", icon: Leaf },
  { id: "animals", label: "Animals", icon: PawPrint },
  { id: "photography", label: "Photography", icon: Camera },
  { id: "comedy", label: "Comedy", icon: Laugh },
  { id: "learning", label: "Learning", icon: GraduationCap },
  { id: "business", label: "Business", icon: Briefcase },
  { id: "cars", label: "Cars", icon: Car },
  { id: "podcasts", label: "Podcasts & radio", icon: Mic },
  { id: "gardening", label: "Gardening", icon: Sprout },
  { id: "local", label: "Local life", icon: MapPin },
];

export const INTEREST_IDS = INTERESTS.map((i) => i.id);
export const interestById = (id: string) => INTERESTS.find((i) => i.id === id);
export const MAX_POST_TOPICS = 3;
export const MAX_INTERESTS = 12;

export const NEWS_TOPICS = [
  { id: "world", label: "World", icon: Globe2 },
  { id: "local", label: "Local", icon: MapPin },
  { id: "politics", label: "Politics", icon: Landmark },
  { id: "business", label: "Business", icon: Briefcase },
  { id: "tech", label: "Tech", icon: Cpu },
  { id: "science", label: "Science", icon: FlaskConical },
  { id: "health", label: "Health", icon: HeartPulse },
  { id: "environment", label: "Environment", icon: Leaf },
  { id: "sport", label: "Sport", icon: Trophy },
  { id: "culture", label: "Culture", icon: Palette },
];
export const newsTopicById = (id: string) => NEWS_TOPICS.find((t) => t.id === id);

// Keyword hints for topic detection. Each also matches plural and -ing/-ed forms.
const HINTS = {
  music: ["music", "song", "gig", "album", "band", "concert", "playlist", "guitar", "piano", "singer", "spotify", "festival", "dj", "lyrics"],
  sport: ["footy", "afl", "nrl", "cricket", "soccer", "football", "basketball", "tennis", "match", "game day", "grand final", "rugby", "netball", "golf", "surf", "olympics", "f1"],
  fitness: ["gym", "run", "running", "workout", "training", "pb", "marathon", "lift", "cardio", "pilates", "yoga", "protein", "reps", "5k", "10k"],
  gaming: ["gaming", "gamer", "xbox", "playstation", "ps5", "nintendo", "switch game", "steam", "fps", "minecraft", "fortnite", "valorant", "rpg"],
  art: ["art", "drawing", "painting", "sketch", "illustration", "artist", "gallery", "canvas", "watercolour", "sculpture", "mural"],
  film: ["film", "movie", "cinema", "series", "tv show", "netflix", "trailer", "director", "actor", "screenplay", "binge"],
  books: ["book", "reading", "novel", "author", "library", "chapter", "bookclub", "poetry", "memoir", "kindle"],
  tech: ["tech", "code", "coding", "app", "ai", "software", "computer", "laptop", "iphone", "android", "startup app", "programming", "javascript", "python", "gadget"],
  science: ["science", "space", "physics", "biology", "chemistry", "research", "nasa", "planet", "experiment", "scientist", "telescope"],
  food: ["food", "recipe", "cooking", "dinner", "lunch", "brunch", "breakfast", "coffee", "restaurant", "baking", "bake", "cafe", "pasta", "pizza", "curry", "sushi", "dessert", "chef", "snack", "vegan", "eat"],
  travel: ["travel", "trip", "holiday", "flight", "roadtrip", "airport", "passport", "backpacking", "hotel", "vacation", "abroad", "itinerary"],
  fashion: ["fashion", "outfit", "style", "ootd", "sneakers", "thrift", "dress", "streetwear", "wardrobe"],
  wellbeing: ["wellbeing", "mindful", "mindfulness", "meditation", "self care", "therapy", "journaling", "burnout", "mental health"],
  nature: ["nature", "hike", "hiking", "bush", "ocean", "sunset", "camping", "beach", "mountain", "forest", "waterfall", "wildlife", "national park"],
  animals: ["dog", "cat", "puppy", "kitten", "pet", "animal", "bird", "horse", "rescue dog", "vet", "kangaroo", "koala"],
  photography: ["photo", "photography", "camera", "shot", "lens", "portrait", "film photo", "35mm", "golden hour"],
  comedy: ["funny", "comedy", "lol", "joke", "meme", "lmao", "standup", "hilarious"],
  learning: ["learn", "study", "uni", "school", "course", "exam", "assignment", "lecture", "tutorial", "homework", "degree"],
  business: ["business", "startup", "career", "job", "money", "invest", "marketing", "entrepreneur", "side hustle", "promotion", "interview", "salary"],
  cars: ["car", "drive", "engine", "motorbike", "ute", "horsepower", "detailing", "road trip car", "ev", "tesla"],
  podcasts: ["podcast", "radio", "episode", "listening to"],
  gardening: ["garden", "gardening", "plant", "veggie", "seedling", "compost", "succulent", "harvest", "tomatoes"],
  local: ["local", "neighbourhood", "suburb", "community", "council", "markets", "town"],
};
// Ambiguous words score half and can't tag a post on their own.
const WEAK = new Set([
  "photo", "camera", "shot", "run", "running", "lift", "training", "pb", "match", "app", "ai", "code", "space", "research",
  "series", "trailer", "director", "actor", "learn", "study", "course", "job", "money", "interview", "promotion",
  "car", "drive", "engine", "local", "town", "community", "eat", "lol", "funny", "episode", "listening to", "radio",
  "chapter", "author", "bush", "pet", "bird", "plant", "style", "dress", "art", "canvas", "gallery", "switch game",
]);
const FORMS = "(s|es|d|ed|ing|er|ers)?";
const PATTERNS = Object.fromEntries(Object.entries(HINTS).map(([id, words]) => [
  id, new RegExp(`(^|[^a-z0-9])(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})${FORMS}(?=[^a-z0-9]|$)`, "g"),
]));

// A topic needs two signals: a hashtag, or more than one of its words (a clear
// word plus at least a weak one). One word alone is too often a figure of
// speech ("the internet is the greatest album"). Repeating a word doesn't count.
export function suggestTopics(text: string | null | undefined): string[] {
  const t = String(text || "").toLowerCase();
  const scored = INTERESTS.map((i) => {
    const tagged = t.includes(`#${i.id}`) ? 4 : 0;
    const re = PATTERNS[i.id];
    const words = new Set(re ? [...t.matchAll(re)].map((m) => m[2]) : []);
    const hits = [...words].reduce((n, w) => n + (WEAK.has(w) ? 1 : 2), 0);
    return { id: i.id, score: tagged + hits };
  }).filter((s) => s.score >= 3);
  return scored.sort((a, b) => b.score - a.score).slice(0, MAX_POST_TOPICS).map((s) => s.id);
}
