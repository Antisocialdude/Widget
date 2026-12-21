import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import {
  searchMovies,
  searchTvShows,
  getImages,
  getDetails,
  getSeason,
  getReleaseDates,
  extractMovieReleaseDates,
  getImageUrl,
  type SearchResult,
  type ImageItem,
} from "./tmdb";
import { syncWidgetsToNative } from "./widgetBridge";

// ─── Types ──────────────────────────────────────
interface EpisodeData {
  episode_number: number;
  name: string;
  air_date: string | null;
  season_number: number;
}

interface MovieWidget {
  id: number;
  kind: "movie";
  title: string;
  releaseDate: string;
  releaseType?: "cinema" | "digital";
  logoUrl: string | null;
  backdropUrl: string;
  flipBackdrop?: boolean;
}

interface TvWidget {
  id: number;
  kind: "tv";
  title: string;
  logoUrl: string | null;
  backdropUrl: string;
  flipBackdrop?: boolean;
  seasonNumber: number;
  episodes: EpisodeData[];
}

type Widget = MovieWidget | TvWidget;

type DeferredPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

// ─── Helpers ────────────────────────────────────
function getTimeLeft(dateStr: string) {
  const target = new Date(dateStr + "T00:00:00").getTime();
  const now = Date.now();
  const total = target - now;
  if (total <= 0) return { total: 0, days: 0, hours: 0, mins: 0, secs: 0 };
  const days = Math.floor(total / (1000 * 60 * 60 * 24));
  const hours = Math.floor((total / (1000 * 60 * 60)) % 24);
  const mins = Math.floor((total / (1000 * 60)) % 60);
  const secs = Math.floor((total / 1000) % 60);
  return { total, days, hours, mins, secs };
}

function formatDate(dateStr: string) {
  return new Date(dateStr + "T00:00:00").toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function getNextEpisode(episodes: EpisodeData[]): EpisodeData | null {
  const now = Date.now();
  const upcoming = episodes
    .filter((ep) => ep.air_date && new Date(ep.air_date + "T00:00:00").getTime() > now)
    .sort(
      (a, b) =>
        new Date(a.air_date! + "T00:00:00").getTime() -
        new Date(b.air_date! + "T00:00:00").getTime()
    );
  return upcoming[0] || null;
}

function getLatestAiredEpisode(episodes: EpisodeData[]): EpisodeData | null {
  const now = Date.now();
  const aired = episodes
    .filter((ep) => ep.air_date && new Date(ep.air_date + "T00:00:00").getTime() <= now)
    .sort(
      (a, b) =>
        new Date(b.air_date! + "T00:00:00").getTime() -
        new Date(a.air_date! + "T00:00:00").getTime()
    );
  return aired[0] || null;
}

// ─── Movie Widget ───────────────────────────────
function MovieCountdownWidget({ widget }: { widget: MovieWidget }) {
  const [timeLeft, setTimeLeft] = useState(getTimeLeft(widget.releaseDate));

  useEffect(() => {
    const timer = setInterval(() => setTimeLeft(getTimeLeft(widget.releaseDate)), 1000);
    return () => clearInterval(timer);
  }, [widget.releaseDate]);

  const isPast = timeLeft.total <= 0;

  return (
    <WidgetShell
      logoUrl={widget.logoUrl}
      backdropUrl={widget.backdropUrl}
      title={widget.title}
      flipBackdrop={widget.flipBackdrop}
    >
      <p className="text-[11px] font-semibold text-white/50 tracking-wider">
        {formatDate(widget.releaseDate)}
      </p>
      {isPast ? (
        <div className="pt-1">
          <span className="text-sm font-bold text-emerald-400/90 drop-shadow-md flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            Available Now
          </span>
        </div>
      ) : (
        <CountdownRow timeLeft={timeLeft} />
      )}
    </WidgetShell>
  );
}

// ─── TV Widget (auto-advances) ──────────────────
function TvCountdownWidget({ widget }: { widget: TvWidget }) {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const nextEp = useMemo(() => getNextEpisode(widget.episodes), [widget.episodes, now]);
  const lastEp = useMemo(() => getLatestAiredEpisode(widget.episodes), [widget.episodes, now]);

  // season is finished
  if (!nextEp) {
    const label = lastEp
      ? `S${widget.seasonNumber} E${lastEp.episode_number}: ${lastEp.name}`
      : `Season ${widget.seasonNumber}`;
    return (
      <WidgetShell
        logoUrl={widget.logoUrl}
        backdropUrl={widget.backdropUrl}
        title={widget.title}
        flipBackdrop={widget.flipBackdrop}
      >
        <div className="pt-0.5">
          <span className="text-sm font-bold text-emerald-400/90 drop-shadow-md flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            Season Complete
          </span>
          <p className="text-[10px] text-white/35 mt-1 tracking-wide">{label}</p>
        </div>
      </WidgetShell>
    );
  }

  const timeLeft = getTimeLeft(nextEp.air_date!);
  void now; // used via nextEp/lastEp dependency

  return (
    <WidgetShell
      logoUrl={widget.logoUrl}
      backdropUrl={widget.backdropUrl}
      title={widget.title}
      flipBackdrop={widget.flipBackdrop}
    >
      <p className="text-[11px] font-semibold text-white/50 tracking-wider">
        {formatDate(nextEp.air_date!)}
      </p>
      <CountdownRow timeLeft={timeLeft} />
      <p className="text-[10px] font-semibold text-violet-400/80 tracking-wide mt-1.5 truncate max-w-[95%]">
        S{widget.seasonNumber} E{nextEp.episode_number}
        {nextEp.name ? `: ${nextEp.name}` : ""}
      </p>
    </WidgetShell>
  );
}

// ─── Shared Widget Shell ────────────────────────
function WidgetShell({
  logoUrl,
  backdropUrl,
  title,
  flipBackdrop,
  children,
}: {
  logoUrl: string | null;
  backdropUrl: string;
  title: string;
  flipBackdrop?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="widget-card relative w-full max-w-[440px] aspect-[16/9] rounded-[24px] overflow-hidden shadow-2xl shadow-black/80 group cursor-default">
      <div className={`absolute inset-0 ${flipBackdrop ? "-scale-x-100" : ""}`}>
        <img
          src={backdropUrl}
          alt=""
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-[2000ms]"
          crossOrigin="anonymous"
        />
      </div>
      <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/20 to-transparent" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/10 to-black/10" />
      <div className="absolute inset-px rounded-[23px] ring-1 ring-white/10 pointer-events-none" />

      <div className="relative h-full flex flex-col justify-between p-5 sm:p-6">
        <div className="flex-1 flex items-start">
          {logoUrl ? (
            <img
              src={logoUrl}
              alt={title}
              className="max-h-[60px] max-w-[55%] object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]"
              crossOrigin="anonymous"
            />
          ) : (
            <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)] uppercase leading-tight max-w-[70%]">
              {title}
            </h2>
          )}
        </div>

        <div className="space-y-0.5">{children}</div>
      </div>
    </div>
  );
}

// ─── Countdown Row ──────────────────────────────
function CountdownRow({
  timeLeft,
}: {
  timeLeft: { days: number; hours: number; mins: number; secs: number };
}) {
  return (
    <div className="flex gap-5 pt-1">
      <CountdownUnit value={timeLeft.days} label="DAYS" />
      <CountdownUnit value={timeLeft.hours} label="HOURS" />
      <CountdownUnit value={timeLeft.mins} label="MINS" />
      <CountdownUnit value={timeLeft.secs} label="SECS" />
    </div>
  );
}

function CountdownUnit({ value, label }: { value: number; label: string }) {
  return (
    <div className="text-center">
      <div
        className="countdown-number text-2xl sm:text-3xl font-black text-white leading-none drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)] tracking-tighter"
        style={{ fontFamily: "-apple-system, 'SF Pro Display', 'Helvetica Neue', sans-serif" }}
      >
        {String(value).padStart(2, "0")}
      </div>
      <div className="text-[8px] font-extrabold text-white/40 tracking-[0.2em] mt-1.5 uppercase">
        {label}
      </div>
    </div>
  );
}

// ─── Backdrop Picker ────────────────────────────
function BackdropPicker({
  backdrops,
  selected,
  onSelect,
}: {
  backdrops: ImageItem[];
  selected: string | null;
  onSelect: (path: string) => void;
}) {
  if (backdrops.length === 0)
    return <p className="text-sm text-white/40 italic">No backdrops available</p>;

  return (
    <div className="grid grid-cols-3 gap-2 max-h-[260px] overflow-y-auto pr-1">
      {backdrops.map((bd, i) => (
        <button
          key={i}
          onClick={() => onSelect(bd.file_path)}
          className={`relative aspect-video rounded-lg overflow-hidden border-2 transition-all hover:scale-105 ${
            selected === bd.file_path
              ? "border-violet-500 ring-2 ring-violet-500/40"
              : "border-transparent hover:border-white/20"
          }`}
        >
          <img
            src={getImageUrl(bd.file_path, "w300")}
            alt=""
            className="w-full h-full object-cover"
            crossOrigin="anonymous"
            loading="lazy"
          />
          {selected === bd.file_path && (
            <div className="absolute inset-0 bg-violet-500/20 flex items-center justify-center">
              <svg className="w-6 h-6 text-white drop-shadow-lg" fill="currentColor" viewBox="0 0 20 20">
                <path
                  fillRule="evenodd"
                  d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                  clipRule="evenodd"
                />
              </svg>
            </div>
          )}
        </button>
      ))}
    </div>
  );
}

// ─── Widget Renderer ────────────────────────────
function WidgetRenderer({ widget }: { widget: Widget }) {
  if (widget.kind === "movie") return <MovieCountdownWidget widget={widget} />;
  return <TvCountdownWidget widget={widget} />;
}

// ─── Preview Widget (for config panel) ──────────
function PreviewWidget({
  selectedItem,
  selectedBackdrop,
  selectedLogo,
  flipBackdrop,
  releaseDate,
  selectedSeasonNum,
  episodes,
}: {
  selectedItem: SearchResult;
  selectedBackdrop: string;
  selectedLogo: string | null;
  flipBackdrop: boolean;
  releaseDate: string;
  selectedSeasonNum: number | null;
  episodes: EpisodeData[];
}) {
  const title = selectedItem.title || selectedItem.name || "";
  const logoUrl = selectedLogo ? getImageUrl(selectedLogo, "w500") : null;
  const backdropUrl = getImageUrl(selectedBackdrop, "w1280");

  if (selectedItem.media_type === "tv" && selectedSeasonNum !== null && episodes.length > 0) {
    const tvWidget: TvWidget = {
      id: 0,
      kind: "tv",
      title,
      logoUrl,
      backdropUrl,
      flipBackdrop,
      seasonNumber: selectedSeasonNum,
      episodes,
    };
    return <TvCountdownWidget widget={tvWidget} />;
  }

  const movieWidget: MovieWidget = {
    id: 0,
    kind: "movie",
    title,
    releaseDate,
    logoUrl,
    backdropUrl,
    flipBackdrop,
  };
  return <MovieCountdownWidget widget={movieWidget} />;
}

// ═══════════════════════════════════════════════
// ─── Main App ─────────────────────────────────
// ═══════════════════════════════════════════════
export default function App() {
  const [apiKey, setApiKey] = useState(() => localStorage.getItem("tmdb_api_key") || "");
  const [apiKeyInput, setApiKeyInput] = useState(apiKey);
  const [isKeySet, setIsKeySet] = useState(!!apiKey);

  const [searchType, setSearchType] = useState<"movie" | "tv">("movie");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);

  const [selectedItem, setSelectedItem] = useState<SearchResult | null>(null);
  const [backdrops, setBackdrops] = useState<ImageItem[]>([]);
  const [logos, setLogos] = useState<ImageItem[]>([]);
  const [selectedBackdrop, setSelectedBackdrop] = useState<string | null>(null);
  const [selectedLogo, setSelectedLogo] = useState<string | null>(null);
  const [flipBackdrop, setFlipBackdrop] = useState(false);
  const [releaseDate, setReleaseDate] = useState("");
  const [releaseType, setReleaseType] = useState<"cinema" | "digital">("cinema");
  const [cinemaDate, setCinemaDate] = useState("");
  const [digitalDate, setDigitalDate] = useState("");
  const [loadingImages, setLoadingImages] = useState(false);

  // TV state
  const [seasons, setSeasons] = useState<any[]>([]);
  const [episodes, setEpisodes] = useState<EpisodeData[]>([]);
  const [selectedSeasonNum, setSelectedSeasonNum] = useState<number | null>(null);
  const [loadingEpisodes, setLoadingEpisodes] = useState(false);

  // Saved widgets
  const [widgets, setWidgets] = useState<Widget[]>(() => {
    const saved = localStorage.getItem("countdown_widgets_v2");
    return saved ? JSON.parse(saved) : [];
  });
  const [installPrompt, setInstallPrompt] = useState<DeferredPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const widgetsInitialized = useRef(false);

  const searchTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  // On mount: skip the first sync (to avoid overwriting native prefs with empty []).
  // After that, sync every change to both localStorage and SharedPreferences.
  useEffect(() => {
    if (!widgetsInitialized.current) {
      widgetsInitialized.current = true;
      // If widgets were loaded from localStorage on mount, push them to native too
      if (widgets.length > 0) {
        syncWidgetsToNative(widgets);
      }
      return;
    }
    syncWidgetsToNative(widgets);
  }, [widgets]);

  useEffect(() => {
    const media = window.matchMedia("(display-mode: standalone)");
    const updateInstalledState = () => {
      setIsInstalled(media.matches || (window.navigator as Navigator & { standalone?: boolean }).standalone === true);
    };

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as DeferredPromptEvent);
    };

    updateInstalledState();
    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    media.addEventListener?.("change", updateInstalledState);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      media.removeEventListener?.("change", updateInstalledState);
    };
  }, []);

  const handleSaveKey = () => {
    localStorage.setItem("tmdb_api_key", apiKeyInput);
    setApiKey(apiKeyInput);
    setIsKeySet(true);
  };

  const handleSearch = useCallback(
    async (q: string) => {
      if (!q.trim() || !apiKey) return;
      setSearching(true);
      try {
        const data =
          searchType === "movie" ? await searchMovies(apiKey, q) : await searchTvShows(apiKey, q);
        setResults(data.slice(0, 12));
      } catch (err) {
        console.error(err);
        setResults([]);
      } finally {
        setSearching(false);
      }
    },
    [apiKey, searchType]
  );

  useEffect(() => {
    if (searchTimeout.current) clearTimeout(searchTimeout.current);
    if (query.trim().length > 1) {
      searchTimeout.current = setTimeout(() => handleSearch(query), 400);
    } else {
      setResults([]);
    }
    return () => {
      if (searchTimeout.current) clearTimeout(searchTimeout.current);
    };
  }, [query, handleSearch]);

  const resetSelection = () => {
    setSelectedItem(null);
    setQuery("");
    setResults([]);
    setBackdrops([]);
    setLogos([]);
    setSelectedBackdrop(null);
    setSelectedLogo(null);
    setFlipBackdrop(false);
    setReleaseDate("");
    setReleaseType("cinema");
    setCinemaDate("");
    setDigitalDate("");
    setSeasons([]);
    setEpisodes([]);
    setSelectedSeasonNum(null);
  };

  const handleSelectItem = async (item: SearchResult) => {
    setSelectedItem(item);
    setLoadingImages(true);
    setBackdrops([]);
    setLogos([]);
    setSelectedBackdrop(null);
    setSelectedLogo(null);
    setFlipBackdrop(false);
    setReleaseType("cinema");
    setCinemaDate("");
    setDigitalDate("");
    setSeasons([]);
    setEpisodes([]);
    setSelectedSeasonNum(null);

    const mediaType = item.media_type === "tv" ? "tv" : "movie";
    const date = mediaType === "movie" ? item.release_date : item.first_air_date;
    setReleaseDate(date || "");
    if (mediaType === "movie") {
      setCinemaDate(date || "");
    }

    try {
      const [images, details, releaseDatesRes] = await Promise.all([
        getImages(apiKey, mediaType as "movie" | "tv", item.id),
        getDetails(apiKey, mediaType as "movie" | "tv", item.id),
        mediaType === "movie"
          ? getReleaseDates(apiKey, item.id).catch(() => null)
          : Promise.resolve(null),
      ]);

      setBackdrops(images.backdrops || []);
      setLogos(images.logos || []);

      if (mediaType === "tv") setSeasons(details.seasons || []);

      if (images.backdrops.length > 0) {
        setSelectedBackdrop(images.backdrops[0].file_path);
      } else if (item.backdrop_path) {
        setSelectedBackdrop(item.backdrop_path);
      }
      if (images.logos.length > 0) setSelectedLogo(images.logos[0].file_path);

      if (mediaType === "movie") {
        const extracted = extractMovieReleaseDates(releaseDatesRes, details.release_date || date);
        setCinemaDate(extracted.cinema);
        setDigitalDate(extracted.digital);
        setReleaseDate(extracted.cinema || details.release_date || date || "");
      } else if (details.first_air_date) {
        setReleaseDate(details.first_air_date);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingImages(false);
    }
  };

  const handleReleaseTypeChange = (type: "cinema" | "digital") => {
    setReleaseType(type);
    if (type === "cinema") {
      setReleaseDate(cinemaDate);
    } else {
      setReleaseDate(digitalDate);
    }
  };

  const handleSeasonChange = async (seasonNum: number) => {
    if (!selectedItem) return;
    setSelectedSeasonNum(seasonNum);
    setEpisodes([]);
    setLoadingEpisodes(true);
    try {
      const data = await getSeason(apiKey, selectedItem.id, seasonNum);
      const eps: EpisodeData[] = (data.episodes || []).map((ep: any) => ({
        episode_number: ep.episode_number,
        name: ep.name,
        air_date: ep.air_date || null,
        season_number: seasonNum,
      }));
      setEpisodes(eps);
      // set release date to next upcoming or first episode
      const next = getNextEpisode(eps);
      if (next?.air_date) setReleaseDate(next.air_date);
      else if (eps[0]?.air_date) setReleaseDate(eps[0].air_date);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingEpisodes(false);
    }
  };

  const handleAddWidget = () => {
    if (!selectedItem || !selectedBackdrop) return;
    const title = selectedItem.title || selectedItem.name || "Unknown";
    const logoUrl = selectedLogo ? getImageUrl(selectedLogo, "w500") : null;
    const backdropUrl = getImageUrl(selectedBackdrop, "w1280");

    let widget: Widget;

    if (selectedItem.media_type === "tv" && selectedSeasonNum !== null && episodes.length > 0) {
      widget = {
        id: Date.now(),
        kind: "tv",
        title,
        logoUrl,
        backdropUrl,
        flipBackdrop,
        seasonNumber: selectedSeasonNum,
        episodes,
      };
    } else {
      if (!releaseDate) return;
      widget = {
        id: Date.now(),
        kind: "movie",
        title,
        releaseDate,
        releaseType,
        logoUrl,
        backdropUrl,
        flipBackdrop,
      };
    }

    setWidgets((prev) => [widget, ...prev]);
    resetSelection();
  };

  const handleToggleFlipWidget = (id: number) => {
    setWidgets((prev) =>
      prev.map((w) => (w.id === id ? { ...w, flipBackdrop: !w.flipBackdrop } : w))
    );
  };

  const handleSetActiveWidget = (id: number) => {
    setWidgets((prev) => {
      const target = prev.find((w) => w.id === id);
      if (!target) return prev;
      return [target, ...prev.filter((w) => w.id !== id)];
    });
    setConfirmDeleteId(null);
  };

  const handleDeleteWidget = (id: number) => {
    setWidgets((prev) => prev.filter((w) => w.id !== id));
    setConfirmDeleteId((curr) => (curr === id ? null : curr));
  };

  const handleInstallApp = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    try {
      await installPrompt.userChoice;
    } catch (error) {
      console.error("Install prompt failed:", error);
    }
    setInstallPrompt(null);
  };

  // ─── API Key Screen ──────────────────────────
  if (!isKeySet) {
    return (
      <div className="min-h-screen bg-dark-900 flex items-center justify-center p-4">
        <div className="glass-panel rounded-2xl p-8 max-w-md w-full text-center space-y-6">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-br from-violet-600 to-indigo-700 shadow-lg">
            <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"
              />
            </svg>
          </div>
          <div>
            <h1 className="text-2xl font-bold text-white mb-2">Movie Countdown Widget</h1>
            <p className="text-white/50 text-sm">
              Enter your TMDB API key to get started. Get one free at{" "}
              <a
                href="https://www.themoviedb.org/settings/api"
                target="_blank"
                className="text-violet-400 hover:text-violet-300 underline"
              >
                themoviedb.org
              </a>
            </p>
          </div>
          <div className="space-y-3">
            <input
              type="text"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="Paste your TMDB API key..."
              className="search-input w-full px-4 py-3 bg-white/5 border border-white/10 rounded-xl text-white placeholder:text-white/30 focus:outline-none text-sm"
            />
            <button
              onClick={handleSaveKey}
              disabled={!apiKeyInput.trim()}
              className="w-full py-3 bg-gradient-to-r from-violet-600 to-indigo-600 text-white font-semibold rounded-xl hover:from-violet-500 hover:to-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
            >
              Continue
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ─── Can we create? ──────────────────────────
  const isTvWithSeason =
    selectedItem?.media_type === "tv" && selectedSeasonNum !== null && episodes.length > 0;
  const isMovieReady = selectedItem?.media_type !== "tv" && !!releaseDate;
  const canCreate = !!selectedItem && !!selectedBackdrop && (isTvWithSeason || isMovieReady);

  // ─── Main UI ─────────────────────────────────
  return (
    <div className="min-h-screen bg-dark-900 text-white">
      {/* Header */}
      <header className="sticky top-0 z-50 glass-panel border-b border-white/5">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-600 to-indigo-700 flex items-center justify-center">
              <svg className="w-5 h-5 text-white" fill="currentColor" viewBox="0 0 20 20">
                <path d="M4 3a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V5a2 2 0 00-2-2H4zm3 2h6v4H7V5zm8 8v2H5v-2h10zM5 11V9h2v2H5zm12-2v2h-2V9h2z" />
              </svg>
            </div>
            <h1 className="text-lg font-bold tracking-tight">
              Countdown <span className="text-violet-400">Widget</span>
            </h1>
          </div>
          <div className="flex items-center gap-2">
            {!isInstalled && installPrompt && (
              <button
                onClick={handleInstallApp}
                className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition"
              >
                Install App
              </button>
            )}
            {isInstalled && (
              <span className="px-3 py-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 text-xs font-semibold border border-emerald-500/20">
                Installed
              </span>
            )}
            <button
              onClick={() => {
                setIsKeySet(false);
                setApiKey("");
                localStorage.removeItem("tmdb_api_key");
              }}
              className="text-xs text-white/40 hover:text-white/70 transition"
            >
              Change API Key
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* ─── LEFT: Config ─── */}
          <div className="space-y-5">
            {/* Search */}
            <div className="glass-panel rounded-xl p-4 space-y-4">
              <h2 className="text-sm font-semibold text-white/70 uppercase tracking-wider">
                Search for a title
              </h2>

              <div className="flex gap-2">
                {(["movie", "tv"] as const).map((type) => (
                  <button
                    key={type}
                    onClick={() => {
                      setSearchType(type);
                      setResults([]);
                      setQuery("");
                    }}
                    className={`flex-1 py-2.5 rounded-lg text-sm font-semibold transition-all ${
                      searchType === type
                        ? "bg-violet-600 text-white shadow-lg shadow-violet-600/30"
                        : "bg-white/5 text-white/50 hover:bg-white/10"
                    }`}
                  >
                    {type === "movie" ? "🎬 Movies" : "📺 TV Shows"}
                  </button>
                ))}
              </div>

              <div className="relative">
                <svg
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                  />
                </svg>
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={`Search ${searchType === "movie" ? "movies" : "TV shows"}...`}
                  className="search-input w-full pl-10 pr-4 py-3 bg-white/5 border border-white/10 rounded-xl text-white placeholder:text-white/30 focus:outline-none text-sm"
                />
                {searching && (
                  <div className="absolute right-3.5 top-1/2 -translate-y-1/2">
                    <div className="w-4 h-4 border-2 border-violet-400 border-t-transparent rounded-full animate-spin" />
                  </div>
                )}
              </div>

              {results.length > 0 && (
                <div className="max-h-[320px] overflow-y-auto space-y-1 -mx-1 px-1">
                  {results.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => handleSelectItem(item)}
                      className={`w-full flex items-center gap-3 p-2 rounded-lg transition-all text-left ${
                        selectedItem?.id === item.id
                          ? "bg-violet-600/20 ring-1 ring-violet-500/50"
                          : "hover:bg-white/5"
                      }`}
                    >
                      {item.poster_path ? (
                        <img
                          src={getImageUrl(item.poster_path, "w92")}
                          alt=""
                          className="w-10 h-14 rounded object-cover flex-shrink-0"
                          crossOrigin="anonymous"
                        />
                      ) : (
                        <div className="w-10 h-14 rounded bg-white/10 flex-shrink-0 flex items-center justify-center text-white/20 text-xs">
                          ?
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-white truncate">
                          {item.title || item.name}
                        </p>
                        <p className="text-xs text-white/40">
                          {(item.release_date || item.first_air_date || "").slice(0, 4) || "TBA"}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Backdrop */}
            {selectedItem && (
              <div className="glass-panel rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-white/70 uppercase tracking-wider">
                    Choose a Backdrop
                  </h2>
                  <button
                    type="button"
                    onClick={() => setFlipBackdrop((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition ${
                      flipBackdrop
                        ? "bg-violet-600 border-violet-500 text-white"
                        : "bg-white/5 border-white/10 text-white/60 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M8 7h12m0 0l-4-4m4 4l-4 4M16 17H4m0 0l4 4m-4-4l4-4"
                      />
                    </svg>
                    {flipBackdrop ? "Flipped" : "Flip Image"}
                  </button>
                </div>
                {loadingImages ? (
                  <div className="flex items-center justify-center py-8">
                    <div className="w-6 h-6 border-2 border-violet-400 border-t-transparent rounded-full animate-spin" />
                  </div>
                ) : (
                  <BackdropPicker
                    backdrops={
                      selectedItem.backdrop_path
                        ? [
                            {
                              file_path: selectedItem.backdrop_path,
                              aspect_ratio: 1.78,
                              height: 0,
                              width: 0,
                              vote_average: 0,
                              vote_count: 0,
                              iso_639_1: null,
                            },
                            ...backdrops.filter((b) => b.file_path !== selectedItem.backdrop_path),
                          ]
                        : backdrops
                    }
                    selected={selectedBackdrop}
                    onSelect={setSelectedBackdrop}
                  />
                )}
              </div>
            )}

            {/* TV: Season & Episode picker */}
            {selectedItem && selectedItem.media_type === "tv" && seasons.length > 0 && (
              <div className="glass-panel rounded-xl p-4 space-y-4">
                <h2 className="text-sm font-semibold text-white/70 uppercase tracking-wider">
                  Select Season to Track
                </h2>

                <div>
                  <label className="text-[11px] font-bold text-white/40 uppercase mb-1.5 block">
                    Season
                  </label>
                  <div className="flex gap-1.5 overflow-x-auto pb-1">
                    {seasons
                      .filter((s) => s.season_number > 0)
                      .map((s) => (
                        <button
                          key={s.id}
                          onClick={() => handleSeasonChange(s.season_number)}
                          className={`px-4 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-all ${
                            selectedSeasonNum === s.season_number
                              ? "bg-violet-600 text-white"
                              : "bg-white/5 text-white/40 hover:bg-white/10"
                          }`}
                        >
                          S{s.season_number}
                        </button>
                      ))}
                  </div>
                </div>

                {selectedSeasonNum !== null && (
                  <div>
                    <label className="text-[11px] font-bold text-white/40 uppercase mb-1.5 block">
                      Episodes ({episodes.length})
                    </label>
                    {loadingEpisodes ? (
                      <div className="py-4 flex justify-center">
                        <div className="w-5 h-5 border-2 border-violet-400 border-t-transparent rounded-full animate-spin" />
                      </div>
                    ) : (
                      <div className="max-h-[180px] overflow-y-auto space-y-1 pr-1">
                        {episodes.map((ep) => {
                          const isPast =
                            ep.air_date && new Date(ep.air_date + "T00:00:00").getTime() <= Date.now();
                          return (
                            <div
                              key={ep.episode_number}
                              className={`flex items-center gap-3 px-3 py-2 rounded-lg text-left ${
                                isPast ? "opacity-40" : "bg-white/5"
                              }`}
                            >
                              <span className="text-[10px] font-bold text-violet-400 w-6 shrink-0">
                                E{ep.episode_number}
                              </span>
                              <span className="text-xs font-medium text-white truncate flex-1">
                                {ep.name}
                              </span>
                              <span className="text-[10px] text-white/30 shrink-0">
                                {ep.air_date || "TBA"}
                              </span>
                              {isPast && (
                                <span className="text-[9px] text-emerald-400 font-bold shrink-0">
                                  AIRED
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <p className="text-[10px] text-white/25 mt-2 italic">
                      The widget will auto-advance to the next upcoming episode
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Logo */}
            {selectedItem && logos.length > 0 && (
              <div className="glass-panel rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-white/70 uppercase tracking-wider">
                    Choose a Logo
                  </h2>
                  <button
                    onClick={() => setSelectedLogo(null)}
                    className={`text-xs px-2.5 py-1 rounded-md transition ${
                      selectedLogo === null
                        ? "bg-violet-600 text-white"
                        : "text-white/40 hover:text-white/70"
                    }`}
                  >
                    Use Text
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 max-h-[200px] overflow-y-auto pr-1">
                  {logos.map((logo, i) => (
                    <button
                      key={i}
                      onClick={() => setSelectedLogo(logo.file_path)}
                      className={`relative aspect-[2.5/1] rounded-lg overflow-hidden border-2 transition-all bg-black/40 p-2 flex items-center justify-center hover:scale-105 ${
                        selectedLogo === logo.file_path
                          ? "border-violet-500 ring-2 ring-violet-500/40"
                          : "border-transparent hover:border-white/20"
                      }`}
                    >
                      <img
                        src={getImageUrl(logo.file_path, "w300")}
                        alt=""
                        className="max-h-full max-w-full object-contain"
                        crossOrigin="anonymous"
                        loading="lazy"
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Release Date (movies only) */}
            {selectedItem && selectedItem.media_type !== "tv" && (
              <div className="glass-panel rounded-xl p-4 space-y-3">
                <h2 className="text-sm font-semibold text-white/70 uppercase tracking-wider">
                  Release Date
                </h2>

                <div className="grid grid-cols-2 gap-2">
                  {(["cinema", "digital"] as const).map((type) => {
                    const optionDate = type === "cinema" ? cinemaDate : digitalDate;
                    const isSelected = releaseType === type;
                    return (
                      <button
                        key={type}
                        onClick={() => handleReleaseTypeChange(type)}
                        className={`p-3 rounded-xl border text-left transition-all ${
                          isSelected
                            ? "bg-violet-600/25 border-violet-500 ring-1 ring-violet-500/40"
                            : "bg-white/5 border-white/10 hover:bg-white/10"
                        }`}
                      >
                        <div className="text-xs font-bold text-white">
                          {type === "cinema" ? "Cinema Release" : "Digital Release"}
                        </div>
                        <div
                          className={`text-[11px] mt-0.5 ${
                            optionDate ? "text-white/60" : "text-white/30 italic"
                          }`}
                        >
                          {optionDate ? formatDate(optionDate) : "Not announced"}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {releaseType === "digital" && !digitalDate && (
                  <p className="text-[11px] text-amber-300/80">
                    No digital release date is listed on TMDB yet — enter one manually below or switch back to Cinema.
                  </p>
                )}

                <input
                  type="date"
                  value={releaseDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    setReleaseDate(val);
                    if (releaseType === "cinema") setCinemaDate(val);
                    else setDigitalDate(val);
                  }}
                  className="w-full px-4 py-2.5 bg-white/5 border border-white/10 rounded-xl text-white focus:outline-none focus:border-violet-500 text-sm"
                />
              </div>
            )}

            {/* Create */}
            {canCreate && (
              <button
                onClick={handleAddWidget}
                className="w-full py-3.5 bg-gradient-to-r from-violet-600 to-indigo-600 text-white font-bold rounded-xl hover:from-violet-500 hover:to-indigo-500 transition-all shadow-lg shadow-violet-600/20 text-sm uppercase tracking-wider"
              >
                ✨ Create Widget
              </button>
            )}
          </div>

          {/* ─── RIGHT: Preview & Widgets ─── */}
          <div className="space-y-5">
            {/* Preview */}
            {selectedItem && selectedBackdrop && (releaseDate || isTvWithSeason) && (
              <div className="space-y-3">
                <h2 className="text-sm font-semibold text-white/40 uppercase tracking-wider">
                  Live Preview
                </h2>
                <div className="flex justify-center">
                  <PreviewWidget
                    selectedItem={selectedItem}
                    selectedBackdrop={selectedBackdrop}
                    selectedLogo={selectedLogo}
                    flipBackdrop={flipBackdrop}
                    releaseDate={releaseDate}
                    selectedSeasonNum={selectedSeasonNum}
                    episodes={episodes}
                  />
                </div>
              </div>
            )}

            {/* Saved */}
            {widgets.length > 0 && (
              <div className="space-y-3">
                <h2 className="text-sm font-semibold text-white/40 uppercase tracking-wider">
                  {selectedItem ? "Your Widgets" : "Your Countdown Widgets"}
                </h2>
                <div className="space-y-5">
                  {widgets.map((w, index) => {
                    const isHomeWidget = index === 0;
                    const isConfirmingDelete = confirmDeleteId === w.id;
                    return (
                      <div key={w.id} className="space-y-2">
                        <div className="flex justify-center">
                          <WidgetRenderer widget={w} />
                        </div>

                        <div className="max-w-[440px] mx-auto flex items-center justify-between gap-2 px-1">
                          <div className="flex items-center gap-2 min-w-0">
                            {isHomeWidget ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/25 text-emerald-400 text-[11px] font-semibold whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                Home Screen
                              </span>
                            ) : (
                              <button
                                onClick={() => handleSetActiveWidget(w.id)}
                                className="px-2.5 py-1.5 rounded-lg bg-violet-600/20 hover:bg-violet-600 border border-violet-500/30 text-violet-300 hover:text-white text-[11px] font-semibold transition whitespace-nowrap"
                              >
                                Use on Home Screen
                              </button>
                            )}
                            {w.kind === "movie" && w.releaseType && (
                              <span className="text-[11px] text-white/40 font-medium truncate">
                                {w.releaseType === "digital" ? "Digital" : "Cinema"}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {!isConfirmingDelete && (
                              <button
                                onClick={() => handleToggleFlipWidget(w.id)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition ${
                                  w.flipBackdrop
                                    ? "bg-violet-600/30 border-violet-500/50 text-violet-200 hover:bg-violet-600/50"
                                    : "bg-white/5 hover:bg-white/10 border-white/10 text-white/60 hover:text-white"
                                }`}
                                title="Flip backdrop image horizontally"
                              >
                                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M8 7h12m0 0l-4-4m4 4l-4 4M16 17H4m0 0l4 4m-4-4l4-4"
                                  />
                                </svg>
                                {w.flipBackdrop ? "Flipped" : "Flip"}
                              </button>
                            )}
                            {isConfirmingDelete ? (
                              <>
                                <button
                                  onClick={() => handleDeleteWidget(w.id)}
                                  className="px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-[11px] font-semibold transition"
                                >
                                  Confirm
                                </button>
                                <button
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-white/60 text-[11px] font-semibold transition"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                onClick={() => setConfirmDeleteId(w.id)}
                                className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-red-600/80 border border-white/10 text-white/60 hover:text-white text-[11px] font-semibold transition"
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Empty */}
            {!selectedItem && widgets.length === 0 && (
              <div className="glass-panel rounded-2xl p-12 text-center space-y-4">
                <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-white/5">
                  <svg
                    className="w-10 h-10 text-white/20"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.5}
                      d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"
                    />
                  </svg>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-white/60">No widgets yet</h3>
                  <p className="text-sm text-white/30 mt-1">
                    Search for a movie or TV show to create your first countdown widget
                  </p>
                </div>
              </div>
            )}

          </div>
        </div>
      </main>

      {/* TMDB Attribution */}
      <footer className="max-w-6xl mx-auto px-4 py-6 mt-8 border-t border-white/5">
        <div className="flex items-center justify-center gap-2 text-xs text-white/30">
          <span>Powered by</span>
          <a href="https://www.themoviedb.org/" target="_blank" className="hover:opacity-80 transition">
            <img
              src="https://www.themoviedb.org/assets/2/v4/logos/v2/blue_short-8e7b30f73a4020692ccca9c88bafe5dcb6f8a62a4c6bc55cd9ba82bb2cd95f6c.svg"
              alt="TMDB"
              className="h-3 inline-block"
              crossOrigin="anonymous"
            />
          </a>
          <span>· This product uses the TMDB API but is not endorsed or certified by TMDB.</span>
        </div>
      </footer>
    </div>
  );
}
