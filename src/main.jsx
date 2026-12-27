import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import Hls from "hls.js";
import {
  Search, Menu, Play, Plus, ChevronRight, ChevronLeft, Star, CalendarDays,
  Clock3, Flame, Bookmark, X, Tv, CirclePlay, Sparkles, UserRound,
  Users, Bell, Settings, Upload, LogOut, History, ListVideo, RefreshCw,
  Heart, Check, Film, Home, SlidersHorizontal, ExternalLink
} from "lucide-react";
import "./styles.css";

const API = "https://graphql.anilist.co";
const STORAGE = {
  list: "ani-watchlist",
  progress: "ani-progress",
  streams: "ani-streams",
  profile: "ani-profile",
  notifications: "ani-notifications"
};

const QUERY = `
query ($page: Int, $perPage: Int, $search: String, $sort: [MediaSort]) {
  Page(page: $page, perPage: $perPage) {
    media(type: ANIME, search: $search, sort: $sort, isAdult: false) {
      id
      title { romaji english native }
      coverImage { extraLarge large }
      bannerImage
      description(asHtml: false)
      episodes
      averageScore
      seasonYear
      format
      genres
      status
      siteUrl
    }
  }
}`;

const POPULAR_QUERY = `
query ($page: Int, $perPage: Int) {
  Page(page: $page, perPage: $perPage) {
    media(type: ANIME, sort: TRENDING_DESC, isAdult: false) {
      id title { romaji english native }
      coverImage { extraLarge large }
      bannerImage description(asHtml: false)
      episodes averageScore seasonYear format genres status siteUrl
    }
  }
}`;

function readStore(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}
function writeStore(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (error) {
    console.warn("Could not save browser data:", error);
  }
}
function normalize(media) {
  return {
    id: media.id,
    title: media.title?.english || media.title?.romaji || "Untitled anime",
    nativeTitle: media.title?.native || "",
    image: media.coverImage?.extraLarge || media.coverImage?.large || "",
    banner: media.bannerImage || media.coverImage?.extraLarge || "",
    description: (media.description || "No description is available yet.").replace(/<[^>]*>/g, ""),
    episodes: media.episodes || 12,
    rating: media.averageScore ? (media.averageScore / 10).toFixed(1) : "—",
    year: media.seasonYear || "—",
    format: media.format || "TV",
    genre: (media.genres || []).slice(0, 3).join(" • "),
    status: media.status || "UNKNOWN",
    url: media.siteUrl || `https://anilist.co/anime/${media.id}`
  };
}
const fallbackAnime = [
  { id: 1, title: "Frieren: Beyond Journey's End", genre: "Adventure • Drama • Fantasy", year: "2023", rating: "9.3", episodes: 28, format: "TV", image: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx154587-4Un5fYz5XyqA.jpg", banner: "", description: "An elf mage reflects on friendship, time, and the meaning of life after the end of a great adventure." },
  { id: 2, title: "The Apothecary Diaries", genre: "Drama • Mystery", year: "2023", rating: "8.9", episodes: 24, format: "TV", image: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx161645-3xF5z2gN5z7b.jpg", banner: "", description: "A clever young apothecary solves mysteries inside the imperial palace." },
  { id: 3, title: "Solo Leveling", genre: "Action • Adventure • Fantasy", year: "2024", rating: "8.6", episodes: 12, format: "TV", image: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx151807-8Y5h9Z2m.jpg", banner: "", description: "The weakest hunter gains a mysterious power that changes his life." },
  { id: 4, title: "DAN DA DAN", genre: "Action • Comedy • Supernatural", year: "2024", rating: "8.6", episodes: 12, format: "TV", image: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx171018-4b8w7k9.jpg", banner: "", description: "Two students investigate the supernatural and discover unexpected powers." }
];

function App() {
  const [page, setPage] = useState("home");
  const [activeNav, setActiveNav] = useState("Home");
  const [anime, setAnime] = useState([]);
  const [selected, setSelected] = useState(null);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(() => readStore(STORAGE.list, []));
  const [progress, setProgress] = useState(() => readStore(STORAGE.progress, {}));
  const [streams, setStreams] = useState(() => readStore(STORAGE.streams, {}));
  const [episode, setEpisode] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [localVideo, setLocalVideo] = useState(null);
  const [profile, setProfile] = useState(() => readStore(STORAGE.profile, { name: "ANI User", username: "@aniuser", bio: "Anime enthusiast", avatar: "A" }));
  const [notifications, setNotifications] = useState(() => readStore(STORAGE.notifications, [{ id: 1, text: "Welcome to ANI! Your anime journey starts here.", read: false }]));
  const [toast, setToast] = useState("");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [streamInput, setStreamInput] = useState("");
  const [importText, setImportText] = useState("");
  const videoRef = useRef(null);

  const chooseLocalVideo = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("video/")) {
      notify("Please choose a video file.");
      event.target.value = "";
      return;
    }
    setLocalVideo({ name: file.name, url: URL.createObjectURL(file) });
    setPlaying(true);
    setStreamInput("");
    notify(`Playing local file: ${file.name}`);
    event.target.value = "";
  };

  useEffect(() => {
    return () => {
      if (localVideo?.url) URL.revokeObjectURL(localVideo.url);
    };
  }, [localVideo]);

  const notify = (message) => {
    setToast(message);
    window.clearTimeout(notify.timer);
    notify.timer = window.setTimeout(() => setToast(""), 2600);
  };

  async function loadAnime(term = "") {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          query: term ? QUERY : POPULAR_QUERY,
          variables: term ? { page: 1, perPage: 24, search: term, sort: ["SEARCH_MATCH"] } : { page: 1, perPage: 24 }
        })
      });
      if (!response.ok) throw new Error(`AniList returned ${response.status}`);
      const data = await response.json();
      const items = data.data.Page.media.map(normalize);
      setAnime(items);
      if (!items.length) setError("No anime matched your search. Try another title.");
    } catch (err) {
      setAnime(fallbackAnime);
      setError("Live catalog couldn't be reached. Showing sample titles instead.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadAnime(); }, []);
  useEffect(() => writeStore(STORAGE.list, saved), [saved]);
  useEffect(() => writeStore(STORAGE.progress, progress), [progress]);
  useEffect(() => writeStore(STORAGE.streams, streams), [streams]);
  useEffect(() => writeStore(STORAGE.profile, profile), [profile]);
  useEffect(() => writeStore(STORAGE.notifications, notifications), [notifications]);

  useEffect(() => {
    if (!playing || !videoRef.current || !selected || localVideo) return;
    const url = streams[`${selected.id}-${episode}`] || "";
    if (!url) return;
    const video = videoRef.current;
    let hls;
    if (url.includes(".m3u8") && Hls.isSupported()) {
      hls = new Hls();
      hls.loadSource(url);
      hls.attachMedia(video);
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (data.fatal) notify("Unable to play this stream. Check the source URL.");
      });
    } else if (video.canPlayType("application/vnd.apple.mpegurl") || !url.includes(".m3u8")) {
      video.src = url;
    } else {
      notify("This browser cannot play this HLS stream.");
    }
    return () => { if (hls) hls.destroy(); };
  }, [playing, selected, episode, streams, localVideo]);

  const filtered = useMemo(() => {
    let items = anime;
    if (query === "MOVIE") items = items.filter(a => a.format === "MOVIE");
    else if (query === "TV") items = items.filter(a => a.format === "TV" || a.format === "TV_SHORT");
    if (search.trim()) items = items.filter(a => a.title.toLowerCase().includes(search.toLowerCase()));
    return items;
  }, [anime, search, query]);

  const toggleSaved = (item) => {
    setSaved(old => old.some(x => x.id === item.id) ? old.filter(x => x.id !== item.id) : [...old, item]);
    notify(saved.some(x => x.id === item.id) ? "Removed from My List" : "Added to My List");
  };
  const openAnime = (item) => {
    setSelected(item);
    setLocalVideo(null);
    setEpisode(progress[item.id]?.episode || 1);
    setStreamInput(streams[`${item.id}-${progress[item.id]?.episode || 1}`] || "");
    setPlaying(false);
    setPage("watch");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const updateProgress = (nextEpisode) => {
    if (!selected) return;
    setEpisode(nextEpisode);
    setLocalVideo(null);
    setPlaying(false);
    setProgress(old => ({ ...old, [selected.id]: { episode: nextEpisode, title: selected.title, image: selected.image, updated: Date.now() } }));
  };
  const go = (target, nav) => {
    setPage(target);
    if (nav) setActiveNav(nav);
    setMobileMenu(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const submitSearch = (event) => {
    event.preventDefault();
    setQuery(search.trim());
    loadAnime(search.trim());
    go("home", "Home");
  };
  const addStream = () => {
    if (!selected || !streamInput.trim()) return;
    setStreams(old => ({ ...old, [`${selected.id}-${episode}`]: streamInput.trim() }));
    setLocalVideo(null);
    setPlaying(true);
    notify("Video source saved for this episode");
  };
  const importList = () => {
    try {
      const parsed = JSON.parse(importText);
      if (!Array.isArray(parsed)) throw new Error("Expected an array");
      const clean = parsed.filter(x => x && x.id && x.title);
      setSaved(old => [...old.filter(x => !clean.some(y => y.id === x.id)), ...clean]);
      setImportText("");
      notify(`Imported ${clean.length} anime`);
    } catch {
      notify("Import failed. Paste a valid ANI JSON list.");
    }
  };
  const markAllRead = () => setNotifications(old => old.map(n => ({ ...n, read: true })));

  return (
    <div className="app-shell">
      <header className="topbar">
        <button className="icon-button mobile-menu" aria-label="Toggle menu" onClick={() => setMobileMenu(v => !v)}><Menu size={21}/></button>
        <button className="brand" onClick={() => go("home", "Home")} aria-label="ANI home"><span className="brand-mark"><Flame size={25} fill="currentColor"/></span><span>AN<span className="brand-light">I</span></span></button>
        <nav className={`main-nav ${mobileMenu ? "nav-open" : ""}`}>
          {["Home", "Movies", "TV Series", "Most Popular", "My List"].map(item => (
            <button key={item} className={activeNav === item ? "nav-link active" : "nav-link"} onClick={() => {
              setActiveNav(item);
              if (item === "My List") go("list", item);
              else { go("home", item); if (item === "Movies") setQuery("MOVIE"); else if (item === "TV Series") setQuery("TV"); else if (item === "Most Popular") { setQuery(""); loadAnime(); } else setQuery(""); }
            }}>{item}</button>
          ))}
        </nav>
        <div className="top-actions">
          <form className="search-box" onSubmit={submitSearch}><Search size={17}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search anime..." aria-label="Search anime"/>{search && <button type="button" onClick={() => { setSearch(""); setQuery(""); loadAnime(); }} aria-label="Clear search"><X size={14}/></button>}</form>
          <button className="avatar" title="Profile" onClick={() => go("profile", "Profile")}>{(profile.name || "A").charAt(0).toUpperCase()}</button>
        </div>
      </header>

      {page === "watch" && selected ? (
        <main className="watch-page">
          <div className="breadcrumbs"><button onClick={() => go("home", "Home")}>Home</button><span>•</span><span>{selected.format}</span><span>•</span><span>Watching {selected.title}</span></div>
          <div className="watch-layout">
            <aside className="episode-sidebar">
              <div className="episode-head"><strong>Episodes</strong><span>{selected.episodes || 1} EP</span></div>
              <div className="episode-list">{Array.from({ length: Math.min(selected.episodes || 1, 100) }, (_, i) => i + 1).map(n => <button key={n} className={episode === n ? "episode-row current" : "episode-row"} onClick={() => updateProgress(n)}><span className="ep-number">{String(n).padStart(2, "0")}</span><span className="ep-title">Episode {n}</span>{episode === n && <span className="ep-play"><Play size={12} fill="currentColor"/></span>}</button>)}</div>
            </aside>
            <section className="player-column">
              <div className="video-frame">
                {playing && (localVideo || streams[`${selected.id}-${episode}`]) ? <video key={localVideo?.url || `${selected.id}-${episode}`} src={localVideo?.url || undefined} ref={videoRef} controls autoPlay playsInline onTimeUpdate={e => {
                  const v = e.currentTarget;
                  if (v.duration && v.currentTime > 5) setProgress(old => ({ ...old, [selected.id]: { episode, title: selected.title, image: selected.image, currentTime: v.currentTime, duration: v.duration, updated: Date.now() } }));
                }} onEnded={() => updateProgress(Math.min(selected.episodes || episode, episode + 1))}/> : <div className="video-overlay" style={{ backgroundImage: `linear-gradient(0deg,#05060ad9,transparent 70%), url("${selected.banner || selected.image}")` }}><div className="episode-stamp">{String(episode).padStart(2, "0")}<span> / {selected.episodes || "?"}</span></div><div className="poster-caption"><span>NOW PLAYING</span><strong>{selected.title}</strong><small>Episode {episode}</small></div><button className="big-play" onClick={() => {
                  const url = streams[`${selected.id}-${episode}`];
                  if (url) setPlaying(true);
                  else notify("Add an authorized video source below to start playback.");
                }} aria-label="Play episode"><Play size={27} fill="currentColor"/></button></div>}
              </div>
              <div className="player-toolbar"><button onClick={() => toggleSaved(selected)}><Plus size={17}/> {saved.some(x => x.id === selected.id) ? "In My List" : "Add to List"}</button><span className="toolbar-spacer"/><button onClick={() => updateProgress(Math.max(1, episode - 1))}><ChevronLeft size={15}/> Prev</button><button onClick={() => updateProgress(Math.min(selected.episodes || episode, episode + 1))}>Next <ChevronRight size={15}/></button></div>
              <div className="source-panel source-setup"><div className="watching-now"><strong>Episode {episode}</strong><span>{selected.title}</span><p>Choose a video from your computer, or use an authorized stream URL.</p></div><div className="source-options"><b>PLAY FROM YOUR DEVICE</b><label className="local-video-picker"><Upload size={16}/> Choose Local Video<input type="file" accept="video/*,.mp4,.webm,.mov,.m4v,.mkv,.avi" onChange={chooseLocalVideo}/></label>{localVideo && <small className="selected-local-file">Selected: {localVideo.name}</small>}<details className="external-source-details"><summary>Use an external video URL instead</summary><div className="source-input-row"><input value={streamInput} onChange={e => setStreamInput(e.target.value)} placeholder="Paste MP4 or .m3u8 URL"/><button className="source-active" onClick={addStream}>Save & Play</button></div><small>Supports direct MP4 and HLS (.m3u8) URLs. A Windows path such as C:\Videos\episode.mp4 cannot be pasted here.</small></details></div></div>
              <div className="detail-strip"><img src={selected.image} alt=""/><div><span className="eyebrow">ANIME DETAILS</span><h2>{selected.title}</h2><p>{selected.description}</p><span className="meta-line">{selected.year} <i/> {selected.genre || selected.format} <i/> {selected.episodes} Episodes</span><p><a href={selected.url} target="_blank" rel="noreferrer">View on AniList <ExternalLink size={12}/></a></p></div></div>
            </section>
          </div>
        </main>
      ) : page === "list" ? (
        <main className="content-page inner-page"><SectionTitle eyebrow="YOUR COLLECTION" title="My List" subtitle={`${saved.length} anime saved for later.`}/>{saved.length ? <div className="anime-grid">{saved.map(item => <AnimeCard key={item.id} item={item} onOpen={openAnime} saved onSave={() => toggleSaved(item)}/>)}</div> : <EmptyState icon={<Bookmark size={38}/>} title="Your list is waiting" text="Save anime from the catalog to keep them here." action={() => go("home", "Home")}/>}</main>
      ) : page === "profile" ? (
        <main className="content-page inner-page">
          <SectionTitle eyebrow="YOUR ACCOUNT" title="Profile" subtitle="Manage your ANI profile and preferences."/>
          <div className="profile-layout"><aside className="profile-menu"><div className="profile-summary"><div className="profile-avatar">{profile.avatar || "A"}</div><strong>{profile.name}</strong><small>{profile.username}</small></div>{[["Profile", UserRound], ["Friends", Users], ["Watchlist", Bookmark], ["Continue watching", History], ["Notifications", Bell], ["List import", Upload], ["Ani Sync settings", Settings]].map(([label, Icon]) => <button key={label} className="profile-nav" onClick={() => go(label === "Watchlist" ? "list" : label === "Continue watching" ? "continue" : label === "Notifications" ? "notifications" : label === "List import" ? "import" : label === "Ani Sync settings" ? "settings" : label === "Friends" ? "friends" : "profile") }><Icon size={16}/>{label}<ChevronRight size={14}/></button>)}</aside><section className="profile-content"><h2>Personal information</h2><label>Display name<input value={profile.name} onChange={e => setProfile(p => ({ ...p, name: e.target.value, avatar: e.target.value.charAt(0).toUpperCase() || "A" }))}/></label><label>Username<input value={profile.username} onChange={e => setProfile(p => ({ ...p, username: e.target.value }))}/></label><label>Bio<textarea value={profile.bio} onChange={e => setProfile(p => ({ ...p, bio: e.target.value }))}/></label><button className="primary-button" onClick={() => notify("Profile saved") }><Check size={16}/> Save profile</button><div className="profile-stats"><div><strong>{saved.length}</strong><span>Watchlist</span></div><div><strong>{Object.keys(progress).length}</strong><span>In progress</span></div><div><strong>{notifications.length}</strong><span>Notifications</span></div></div></section></div>
        </main>
      ) : page === "continue" ? (
        <main className="content-page inner-page"><SectionTitle eyebrow="PICK UP WHERE YOU LEFT OFF" title="Continue Watching" subtitle="Your playback progress is saved on this device."/><div className="anime-grid">{Object.entries(progress).map(([id, p]) => <AnimeCard key={id} item={{ id: Number(id), title: p.title, image: p.image, episodes: `Episode ${p.episode}`, year: "", genre: "Continue watching" }} onOpen={() => { const found = anime.find(a => a.id === Number(id)) || saved.find(a => a.id === Number(id)) || { ...p, id: Number(id), episodes: p.episode }; openAnime(found); }} />)}</div>{!Object.keys(progress).length && <EmptyState icon={<History size={38}/>} title="Nothing to continue yet" text="Start watching an anime and it will appear here." action={() => go("home", "Home")}/>}</main>
      ) : page === "notifications" ? (
        <main className="content-page inner-page"><SectionTitle eyebrow="UPDATES" title="Notifications" subtitle="Your latest ANI activity."/><button className="text-link" onClick={markAllRead}>Mark all as read</button><div className="notification-list">{notifications.map(n => <div className={n.read ? "notification read" : "notification"} key={n.id}><Bell size={17}/><span>{n.text}</span>{!n.read && <i/>}</div>)}</div></main>
      ) : page === "import" ? (
        <main className="content-page inner-page"><SectionTitle eyebrow="MOVE YOUR COLLECTION" title="List Import" subtitle="Import an ANI JSON watchlist saved from another device."/><div className="profile-content import-box"><label>Paste JSON list<textarea rows="8" value={importText} onChange={e => setImportText(e.target.value)} placeholder={'[{"id": 123, "title": "Anime title", "image": "https://..."}]'}/></label><button className="primary-button" onClick={importList}><Upload size={16}/> Import list</button><small>Expected format: an array of anime objects containing id and title.</small></div></main>
      ) : page === "settings" ? (
        <main className="content-page inner-page"><SectionTitle eyebrow="PREFERENCES" title="Ani Sync Settings" subtitle="Choose how this browser stores your ANI data."/><div className="profile-content settings-box"><div><strong>Local data storage</strong><p>Your watchlist, profile, playback progress, and stream URLs are saved in this browser.</p></div><button className="secondary-button" onClick={() => { if (window.confirm("Clear saved watchlist and playback progress?")) { setSaved([]); setProgress({}); setStreams({}); notify("Local watch data cleared"); } }}>Clear watch data</button><div><strong>Cross-device sync</strong><p>Cloud synchronization requires an account and backend, which is not connected yet.</p><badge className="status-pill">Not connected</badge></div></div></main>
      ) : page === "friends" ? (
        <main className="content-page inner-page"><SectionTitle eyebrow="COMMUNITY" title="Friends" subtitle="Friend connections will be available when account services are connected."/><EmptyState icon={<Users size={38}/>} title="Your community starts here" text="Friend requests and shared activity need a backend account system." action={() => go("settings")}/></main>
      ) : (
        <main>
          <section className="hero" style={{ "--hero-image": `url(${anime[0]?.banner || anime[0]?.image || ""})` }}><div className="hero-shade"/><div className="hero-content"><div className="hero-kicker"><span className="live-dot"/> YOUR ANIME DESTINATION <span className="kicker-line"/> ANI</div><h1>Discover your<br/>next <em>favorite</em>.</h1><p className="hero-subtitle">A home for every story you want to watch.</p><div className="hero-meta"><span className="rating"><Star size={14} fill="currentColor"/> Curated anime</span><span>Movies</span><span>TV Series</span><span>New discoveries</span></div><p className="hero-description">Explore anime, build your watchlist, and keep track of every episode in one place.</p><div className="hero-buttons"><button className="primary-button" onClick={() => anime[0] && openAnime(anime[0])}><Play size={17} fill="currentColor"/> Explore anime</button><button className="secondary-button" onClick={() => go("list", "My List")}><Bookmark size={17}/> My List</button></div></div><div className="hero-art-label"><span>YOUR ANIME SPACE</span><strong>ANI</strong><small>WATCH • TRACK • DISCOVER</small></div></section>
          <div className="content-page home-content">
            <section className="quick-stats"><div><span className="stat-icon"><Flame size={18}/></span><div><b>Trending now</b><small>Popular anime</small></div></div><div><span className="stat-icon"><Film size={18}/></span><div><b>Anime movies</b><small>Stories on the big screen</small></div></div><div><span className="stat-icon"><Clock3 size={18}/></span><div><b>Continue watching</b><small>Your saved progress</small></div></div><div><span className="stat-icon"><Sparkles size={18}/></span><div><b>Discover</b><small>Find your next favorite</small></div></div></section>
            {error && <p className="api-notice">{error}</p>}
            <section className="catalog-section"><div className="section-heading"><div><span className="eyebrow">{query ? "SEARCH" : "ANILIST CATALOG"}</span><h2>{query ? `Results for "${query}"` : "Trending anime"}<span className="heading-dot">.</span></h2></div><button className="text-link" onClick={() => { setSearch(""); setQuery(""); loadAnime(); }}>Refresh catalog <RefreshCw size={14}/></button></div>{loading ? <div className="loading-grid">{Array.from({ length: 8 }, (_, i) => <div className="skeleton" key={i}/>)}</div> : filtered.length ? <div className="anime-grid">{filtered.slice(0, 12).map(a => <AnimeCard key={a.id} item={a} onOpen={openAnime} saved={saved.some(x => x.id === a.id)} onSave={() => toggleSaved(a)}/>)}</div> : <div className="no-results">No anime found. Try another title.</div>}</section>
            <footer className="footer"><span className="brand mini"><span className="brand-mark"><Flame size={20} fill="currentColor"/></span>ANI</span><span>Anime information provided by AniList. Stream only content you have rights to access.</span><span>© 2026 ANI</span></footer>
          </div>
        </main>
      )}
      {toast && <div className="toast"><Sparkles size={16}/>{toast}</div>}
    </div>
  );
}

function SectionTitle({ eyebrow, title, subtitle }) {
  return <div className="section-heading page-title"><div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{subtitle}</p></div></div>;
}
function EmptyState({ icon, title, text, action }) {
  return <div className="empty-state">{icon}<h2>{title}</h2><p>{text}</p><button className="primary-button" onClick={action}>Explore ANI</button></div>;
}
function AnimeCard({ item, onOpen, saved, onSave }) {
  return <article className="anime-card"><button className="poster-button" onClick={() => onOpen(item)} aria-label={`Open ${item.title}`}><img src={item.image} alt={`${item.title} poster`} loading="lazy" onError={e => { e.currentTarget.style.opacity = 0.25; }}/><span className="poster-gradient"/><span className="card-play"><Play size={20} fill="currentColor"/></span><span className="card-episode">{item.episodes} {typeof item.episodes === "number" ? "episodes" : ""}</span></button><div className="card-info"><div className="card-title-row"><button className="card-title" onClick={() => onOpen(item)}>{item.title}</button>{onSave && <button className={saved ? "save-button saved" : "save-button"} onClick={() => onSave(item)} aria-label={saved ? "Remove from My List" : "Add to My List"}>{saved ? <Check size={16}/> : <Plus size={16}/>}</button>}</div><div className="card-meta"><span>{item.year}</span><span className="meta-separator">•</span><span>{item.genre || item.format}</span><span className="card-rating"><Star size={12} fill="currentColor"/> {item.rating || "—"}</span></div></div></article>;
}

createRoot(document.getElementById("root")).render(<App />);
