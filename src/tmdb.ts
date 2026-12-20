const IMAGE_BASE = "https://image.tmdb.org/t/p";

export interface SearchResult {
  id: number;
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  poster_path: string | null;
  backdrop_path: string | null;
  overview: string;
  media_type?: string;
}

export interface ImageItem {
  aspect_ratio: number;
  height: number;
  width: number;
  file_path: string;
  vote_average: number;
  vote_count: number;
  iso_639_1: string | null;
}

export interface ImagesResponse {
  id: number;
  backdrops: ImageItem[];
  logos: ImageItem[];
  posters: ImageItem[];
}

export function getImageUrl(path: string | null, size: string = "w500"): string {
  if (!path) return "";
  return `${IMAGE_BASE}/${size}${path}`;
}

export async function searchMulti(
  apiKey: string,
  query: string
): Promise<SearchResult[]> {
  const url = `https://api.themoviedb.org/3/search/multi?api_key=${apiKey}&query=${encodeURIComponent(query)}&include_adult=false&page=1`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("Search failed");
  const data = await res.json();
  return (data.results || []).filter(
    (r: any) => r.media_type === "movie" || r.media_type === "tv"
  );
}

export async function searchMovies(
  apiKey: string,
  query: string
): Promise<SearchResult[]> {
  const url = `https://api.themoviedb.org/3/search/movie?api_key=${apiKey}&query=${encodeURIComponent(query)}&include_adult=false&page=1`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("Search failed");
  const data = await res.json();
  return (data.results || []).map((r: any) => ({ ...r, media_type: "movie" }));
}

export async function searchTvShows(
  apiKey: string,
  query: string
): Promise<SearchResult[]> {
  const url = `https://api.themoviedb.org/3/search/tv?api_key=${apiKey}&query=${encodeURIComponent(query)}&include_adult=false&page=1`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("Search failed");
  const data = await res.json();
  return (data.results || []).map((r: any) => ({ ...r, media_type: "tv" }));
}

export async function getImages(
  apiKey: string,
  mediaType: "movie" | "tv",
  id: number
): Promise<ImagesResponse> {
  const url = `https://api.themoviedb.org/3/${mediaType}/${id}/images?api_key=${apiKey}&include_image_language=en,null`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("Failed to fetch images");
  return res.json();
}

export async function getDetails(
  apiKey: string,
  mediaType: "movie" | "tv",
  id: number
): Promise<any> {
  const url = `https://api.themoviedb.org/3/${mediaType}/${id}?api_key=${apiKey}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("Failed to fetch details");
  return res.json();
}

export async function getSeason(
  apiKey: string,
  tvId: number,
  seasonNumber: number
): Promise<any> {
  const url = `https://api.themoviedb.org/3/tv/${tvId}/season/${seasonNumber}?api_key=${apiKey}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("Failed to fetch season details");
  return res.json();
}
