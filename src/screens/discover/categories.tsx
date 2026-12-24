import { AudioLines, Disc3, Flame, Guitar, Headphones, Heart, Mic2, Music2 } from "lucide-react";

import "./categories.css";

export const discoverCategories = [
  { title: "New releases", query: "new music", icon: Disc3 },
  { title: "Zed", query: "Zambian music", icon: Music2 },
  { title: "Naija", query: "Nigerian music", icon: AudioLines },
  { title: "Gospel", query: "Gospel", icon: Headphones },
  { title: "Afrobeats", query: "Afrobeats", icon: Music2 },
  { title: "Zamrock", query: "Zamrock", icon: Guitar },
  { title: "Hip-hop", query: "Hip-hop", icon: Mic2 },
  { title: "R&B", query: "R&B", icon: AudioLines },
  { title: "Pop", query: "Pop", icon: Music2 },
  { title: "Dancehall", query: "Dancehall", icon: Flame },
  { title: "Soul classics", query: "Soul classics", icon: Heart },
];

export function DiscoverCategories({ onChoose, limit }: { onChoose: (query: string) => void; limit?: number }) {
  return <div className="discover-category-grid">{discoverCategories.slice(0, limit).map(({ title, query, icon: Icon }) =>
    <button key={title} className="home-discover-card" onClick={() => onChoose(query)}>
      <strong>{title}</strong>
      <span className="home-discover-card-art" aria-hidden="true"><Icon size={48} strokeWidth={1.6} /></span>
    </button>,
  )}</div>;
}
