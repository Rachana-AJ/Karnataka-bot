import React, { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Send, Loader2 } from "lucide-react";
import ChatMessage from "./ChatMessage";
import SuggestedQuestions from "./SuggestedQuestions";
import { useToast } from "@/hooks/use-toast";

import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  useMapEvents,
  Polyline,
  GeoJSON,
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

type Message = { role: "user" | "assistant"; content: string };

const RED_ICON_URL =
  "https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-red.png";
const BLUE_ICON_URL =
  "https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-blue.png";
const SHADOW_URL =
  "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png";

const redIcon = new L.Icon({
  iconUrl: RED_ICON_URL,
  shadowUrl: SHADOW_URL,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
});

const blueIcon = new L.Icon({
  iconUrl: BLUE_ICON_URL,
  shadowUrl: SHADOW_URL,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
});

const DEFAULT_CENTER: [number, number] = [12.9716, 77.5946]; // Bangalore

// Haversine distance (km)
function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180.0;
  const R = 6371.0088;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function formatTravelTimeFromSeconds(seconds: number) {
  if (!isFinite(seconds) || seconds <= 0) return "N/A";
  const totalMinutes = Math.round(seconds / 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${m} min`;
  return `${h} h ${m} min`;
}

const ChatInterface: React.FC = () => {
  const { toast } = useToast();

  // Chat state
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  // Map-related state
  const [searchMarker, setSearchMarker] = useState<{ lat: number; lng: number; label?: string } | null>(null); // Point A (origin preference)
  const [clickMarker, setClickMarker] = useState<{ lat: number; lng: number } | null>(null); // Point B
  const [routeGeoJson, setRouteGeoJson] = useState<any | null>(null);
  const [routeInfo, setRouteInfo] = useState<{ distanceKm: number; travelTimeStr: string } | null>(null);

  // weather & places
  const [nearbyResults, setNearbyResults] = useState<any[]>([]);
  const [weatherCache, setWeatherCache] = useState<Record<string, any>>({}); // cache by "lat,lng"

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const messagesRef = useRef<Message[]>([]);
  const mapRef = useRef<L.Map | null>(null);

  useEffect(() => {
    messagesRef.current = messages;
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // ---------- Helper: shorten long place names ----------
const shortenPlace = (fullName: string) => {
  if (!fullName) return fullName;
  return fullName.split(",")[0]; // take only city/village name
};

// ---------- Map click handler (FINAL WORKING VERSION) ----------
const MapClickHandler = () => {
  useMapEvents({
    async click(e) {
      const lat = e.latlng?.lat;
      const lng = e.latlng?.lng;

      if (!lat || !lng) return;

      setClickMarker({ lat, lng });

      if (searchMarker) {
        fetchOsrmAndShowRoute(searchMarker.lat, searchMarker.lng, lat, lng);
        return;
      }

      // 1️⃣ Reverse geocode
      const placeName = await reverseGeocode(lat, lng);
      const locationName = placeName || `Lat: ${lat}, Lng: ${lng}`;

       // 2️⃣ Use shortened name for Unsplash
      const cleanName = placeName ? shortenPlace(placeName) : "";

      // 2️⃣ Fetch image directly
      const imageUrl = await fetchPlaceImage(locationName);

      // 3️⃣ Send message with text + IMAGE URL (your slider will auto-detect it)
     const finalMsg = imageUrl && imageUrl.startsWith("http")
  ? `${locationName}\n${imageUrl}`
  : locationName;


      const userMsg: Message = { role: "user", content: finalMsg };
      setMessages((prev) => [...prev, userMsg]);

      callChat(messagesRef.current, userMsg).catch(console.error);
    },
  });
  return null;
};


  // Convert clicked coordinates to place name and autofill input box
const reverseGeocode = async (lat: number, lng: number) => {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json`
    );

    const data = await res.json();

    if (data && data.display_name) {
      setInput(data.display_name); // auto-fill textbox
      return data.display_name;
    } else {
      setInput(`Lat: ${lat}, Lng: ${lng}`);
      return null;
    }
  } catch (err) {
    console.error("Reverse geocode error:", err);
    setInput(`Lat: ${lat}, Lng: ${lng}`);
  }
};

  // ---------- Fetch image of clicked place ----------
const fetchPlaceImage = async (place: string) => {
  try {
    const url = `https://api.unsplash.com/search/photos?query=${encodeURIComponent(place)}&client_id=_JMSi0ZmYapPr_IJCEUEbJ1M_J9kRwm-xsNUwcw2EVA`;
    const res = await fetch(url);
    const data = await res.json();

    if (data?.results?.length > 0) {
      return data.results[0].urls.small;
    }
  } catch (e) {
    console.error("Image fetch error:", e);
  }
  return null;
};



  // ---------- OSRM route helper ----------
  const fetchOsrmAndShowRoute = useCallback(async (...coords: number[]) => {
    // coords expected as latA, lonA, latB, lonB OR an ordered list lat1, lon1, lat2, lon2, ...
    setIsLoading(true);
    try {
      // Build coordinate pairs string lon,lat;lon,lat;...
      const pairs: string[] = [];
      for (let i = 0; i + 1 < coords.length; i += 2) {
        const lat = coords[i];
        const lon = coords[i + 1];
        pairs.push(`${lon},${lat}`);
      }
      const coordsStr = pairs.join(";");
      const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${coordsStr}?overview=full&geometries=geojson&steps=false&alternatives=false`;

      const resp = await fetch(osrmUrl);
      if (!resp.ok) throw new Error(`OSRM ${resp.status}`);
      const data = await resp.json();
      if (!data?.routes?.length) throw new Error("No routes returned");

      const route = data.routes[0];
      const geojson = route.geometry;
      setRouteGeoJson(geojson);

      const distanceKm = route.distance / 1000;
      const travelTimeStr = formatTravelTimeFromSeconds(route.duration);
      setRouteInfo({ distanceKm, travelTimeStr });

      // center to midpoint
      if (mapRef.current && Array.isArray(geojson.coordinates) && geojson.coordinates.length) {
        const coordsLatLng = geojson.coordinates.map((c: any) => [c[1], c[0]]);
        const mid = coordsLatLng[Math.floor(coordsLatLng.length / 2)];
        mapRef.current.fitBounds(coordsLatLng as any, { padding: [40, 40] });
      }
    } catch (err) {
      console.warn("OSRM route failed:", err);
      setRouteGeoJson(null);
      setRouteInfo(null);
      toast({ title: "Routing failed", description: "Could not compute driving route.", variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  }, [toast]);

  // ---------- Geocode single place (Nominatim) ----------
  const geocodePlace = useCallback(async (place: string) => {
    if (!place || !place.trim()) return null;
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(place)}&limit=1`;
      const res = await fetch(url, { headers: { "Accept-Language": "en" } });
      if (!res.ok) throw new Error(`Geocode ${res.status}`);
      const arr = await res.json();
      if (!Array.isArray(arr) || arr.length === 0) return null;
      const it = arr[0];
      const lat = parseFloat(it.lat);
      const lng = parseFloat(it.lon ?? it.lng ?? "");
      if (!isFinite(lat) || !isFinite(lng)) return null;
      return { lat, lng, label: it.display_name ?? place };
    } catch (err) {
      console.error("geocodePlace error:", err);
      return null;
    }
  }, []);

  // ---------- Fetch Unsplash Images ----------
const fetchUnsplashImages = async (query: string) => {
  try {
    const UNSPLASH_URL = `https://api.unsplash.com/search/photos?query=${encodeURIComponent(
      query
    )}&per_page=6&client_id=${import.meta.env.VITE_UNSPLASH_ACCESS_KEY}`;

    const res = await fetch(UNSPLASH_URL);
    if (!res.ok) return [];

    const json = await res.json();
    if (!json?.results) return [];

    return json.results.map((img: any) => img.urls.small);
  } catch (err) {
    console.error("Unsplash error:", err);
    return [];
  }
};


  // ---------- Extract multiple place tokens from user message ----------
  // Strategy: split by commas and " and " / " & " / " to " and then trim words like 'visit', 'travel', 'for', durations.
  const extractPlacesFromText = (text: string) => {
    if (!text) return [];
    // normalize
    let t = text.replace(/\s+/g, " ").trim();

    // replace connectors with commas
    t = t.replace(/\b(to|visit|visiting|travel to|travel|go to|and|&|,|\/|then|->)\b/gi, ",");
    // split by comma
    const parts = t.split(",").map((p) => p.trim()).filter(Boolean);

    // filter out tokens that look like times/durations or short words
    const stopWordsRegex = /^(for|in|days|day|hours|hour|please|i|want|wish|would|like|the|a|an|my|on|at|from)$/i;
    const candidates = parts
      .map((p) => {
        // remove trailing phrases like 'for 2 days'
        const cleaned = p.replace(/\bfor\s+\d+\s*(days|day|hours|hrs|hr)\b/gi, "").trim();
        // remove leading verbs
        return cleaned.replace(/^(i\s+want\s+to\s+visit|i\s+wish\s+to\s+visit|i\s+want|please)\b/gi, "").trim();
      })
      .filter((p) => p.length > 1 && !stopWordsRegex.test(p))
      .slice(0, 12); // cap to 12 places to be safe

    return candidates;
  };

  // ----------------- METHOD 1: Regex based location extraction -----------------
  const extractLocationRegex = (text: string): string | null => {
    if (!text) return null;

    // Common weather phrases — we only run regex extraction for weather-like queries to avoid false positives
    const weatherRegex = /\b(weather|climate|rain|raining|temperature|hot|cold|forecast)\b/i;

    if (!weatherRegex.test(text)) return null; // run only on weather-related queries

    // extract location after keywords
    const regexList = [
      /\bweather\s+(?:in|at|of)\s+([A-Za-z\s]+)$/i,
      /\bclimate\s+(?:in|at|of)\s+([A-Za-z\s]+)$/i,
      /\brain\s+(?:in|at|of)\s+([A-Za-z\s]+)$/i,
      /\btemperature\s+(?:in|at|of)\s+([A-Za-z\s]+)$/i,
      /(?:in|at|to)\s+([A-Za-z\s]+)$/i,
    ];

    for (const reg of regexList) {
      const match = text.match(reg);
      if (match) {
        const place = match[1];
        if (place) return place.trim();
      }
    }

    // fallback: try to capture "weather <place>" without preposition
    const alt = text.match(/\bweather\s+([A-Za-z\s]+)$/i);
    if (alt && alt[1]) return alt[1].trim();

    return null;
  };

  // ----------------- METHOD 3: Keyword weather intent + fallback reverse geocoding -----------------
  const hasWeatherIntent = (text: string): boolean => {
    return /\b(weather|rain|raining|climate|hot|cold|sunny|temperature|forecast)\b/i.test(text);
  };

  // Open-Meteo Reverse Geocoding
  const reverseGeocodeFree = async (query: string) => {
    try {
      const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=1&language=en&format=json`;
      const res = await fetch(url);
      if (!res.ok) {
        console.warn("reverseGeocodeFree: non-OK response", res.status);
        return null;
      }
      const json = await res.json();

      if (json?.results?.length > 0) {
        const r = json.results[0];
        // open-meteo returns {id, name, latitude, longitude, country, ...}
        return { lat: r.latitude, lng: r.longitude, label: r.name + (r.country ? `, ${r.country}` : "") };
      }
    } catch (err) {
      console.warn("reverseGeocodeFree error:", err);
    }
    return null;
  };

  // ---------- Fetch weather and compute simple score ----------
  // Use Open-Meteo: hourly=precipitation_probability,temperature_2m; use next 12 hours max pop
  const fetchWeatherMaxPop = useCallback(async (lat: number, lon: number) => {
    const key = `${lat.toFixed(6)},${lon.toFixed(6)}`;
    if (weatherCache[key]) return weatherCache[key];
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=precipitation_probability,temperature_2m&current_weather=true&timezone=UTC`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Weather ${res.status}`);
      const json = await res.json();
      const hourly = json.hourly ?? null;
      let maxPop = 0;
      if (hourly && Array.isArray(hourly.precipitation_probability)) {
        // take first 12 hours
        const pops = hourly.precipitation_probability.slice(0, 12).map((v: any) => Number(v) ?? 0);
        maxPop = Math.max(...pops, 0);
      }
      const current = json.current_weather ?? null;
      const result = { maxPop: maxPop / 100, temp: current?.temperature ?? null, raw: json };
      setWeatherCache((prev) => ({ ...prev, [key]: result }));
      return result;
    } catch (err) {
      console.warn("fetchWeatherMaxPop error:", err);
      return { maxPop: 0, temp: null, raw: null };
    }
  }, [weatherCache]);

  // weather score: higher is better
  // maxPop <0.3 => 3 (good), 0.3-0.6 =>2 (ok), >0.6 =>1 (bad)
  const weatherScoreFromMaxPop = (maxPop: number) => {
    if (maxPop < 0.3) return 3;
    if (maxPop < 0.6) return 2;
    return 1;
  };

  // ---------- Greedy nearest-neighbour order optimization starting from origin ----------
  const greedyOrder = (origin: [number, number], points: { lat: number; lng: number; label?: string; score?: number }[]) => {
    const order: typeof points = [];
    const remaining = points.slice();
    let current = { lat: origin[0], lng: origin[1] };
    while (remaining.length) {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const d = haversineDistanceKm(current.lat, current.lng, remaining[i].lat, remaining[i].lng);
        // incorporate weather score as a tiebreaker: prefer higher score when distances similar
        const scoreFactor = (remaining[i].score ?? 2) * 0.001; // small preference
        const metric = d - scoreFactor;
        if (metric < bestDist) {
          bestDist = metric;
          bestIdx = i;
        }
      }
      const picked = remaining.splice(bestIdx, 1)[0];
      order.push(picked);
      current = { lat: picked.lat, lng: picked.lng };
    }
    return order;
  };

  // ---------- Main "weather-smart optimization" flow ----------
  // Input: array of place strings
  const weatherSmartOptimize = useCallback(async (placeNames: string[], originPrefer?: { lat: number; lng: number } | null) => {
    if (!placeNames || placeNames.length === 0) return null;

    const geocoded: { name: string; lat: number; lng: number; label?: string; maxPop?: number; score?: number }[] = [];

    // geocode each
    for (const name of placeNames) {
      const g = await geocodePlace(name);
      if (!g) {
        // ignore not found places but keep name with null coords
        continue;
      }
      const { lat, lng, label } = g;
      // fetch weather pop
      const w = await fetchWeatherMaxPop(lat, lng);
      const maxPop = w?.maxPop ?? 0;
      const score = weatherScoreFromMaxPop(maxPop);
      geocoded.push({ name, lat, lng, label, maxPop, score });
    }

    if (geocoded.length === 0) return null;

    // determine origin: searchMarker if provided else provided originPrefer else DEFAULT_CENTER
    const origin = originPrefer ? [originPrefer.lat, originPrefer.lng] : searchMarker ? [searchMarker.lat, searchMarker.lng] : DEFAULT_CENTER;

    // Sort primarily by weather score descending (so good weather first), but keep spatial coherence via greedyNearest
    // We'll run greedy nearest but ensure high-scoring places are slightly preferred via their scores used in greedyOrder metric.
    const ordered = greedyOrder([origin[0], origin[1]], geocoded);

    // Build OSRM coordinate sequence: origin -> ordered places
    // origin might be searchMarker or DEFAULT_CENTER
    const coordsForOsrm: [number, number][] = [];
    coordsForOsrm.push([origin[0], origin[1]]);
    ordered.forEach((p) => coordsForOsrm.push([p.lat, p.lng]));

    // Call OSRM with the sequence (lon,lat pairs)
    try {
      // build lon,lat;lon,lat...
      const coordPairs = coordsForOsrm.map((c) => `${c[1]},${c[0]}`).join(";");
      const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${coordPairs}?overview=full&geometries=geojson&steps=false&alternatives=false`;
      const resp = await fetch(osrmUrl);
      if (!resp.ok) throw new Error(`OSRM ${resp.status}`);
      const data = await resp.json();
      if (!data?.routes?.length) throw new Error("No OSRM route");

      const route = data.routes[0];
      const geojson = route.geometry;
      setRouteGeoJson(geojson);
      const distanceKm = route.distance / 1000;
      const travelTimeStr = formatTravelTimeFromSeconds(route.duration);
      setRouteInfo({ distanceKm, travelTimeStr });

      // center map to route
      if (mapRef.current && Array.isArray(geojson.coordinates) && geojson.coordinates.length) {
        const coordsLatLng = geojson.coordinates.map((c: any) => [c[1], c[0]]);
        mapRef.current.fitBounds(coordsLatLng as any, { padding: [40, 40] });
      }

      // Prepare user-facing ordered list with weather emoji and notes
      const weatherEmoji = (maxPop: number | undefined) => {
        if (maxPop == null) return "🌤️";
        if (maxPop < 0.3) return "🌤️";
        if (maxPop < 0.6) return "⛅";
        return "🌧️";
      };

      const lines = ordered.map((p, idx) => {
        const emoji = weatherEmoji(p.maxPop);
        const labelShort = p.label?.split(",")[0] ?? p.name;
        const popPercent = p.maxPop != null ? Math.round(p.maxPop * 100) : 0;
        return `${idx + 1}. ${emoji} ${labelShort} (rain ${popPercent}%)`;
      });

      const assistantContent =
        `🔎 Weather-smart optimized route (best -> worst weather + shortest path):\n\n` +
        lines.join("\n") +
        `\n\n🛣️ Total distance: ${distanceKm.toFixed(2)} km — ${travelTimeStr}\n` +
        `(if travelling at ~50 km/hr)`;

      // append assistant message describing plan
     // Fetch an image for each place (ONLY top 1 to avoid spam)
const imageLines: string[] = [];
for (const p of ordered) {
  const shortName = p.label?.split(",")[0] ?? p.name;
  const imgs = await fetchUnsplashImages(shortName);
  if (imgs.length > 0) {
    imageLines.push(`📍 ${shortName}\n🖼️ ${imgs[0]}`);
  }
}

const fullMsg =
  assistantContent +
  (imageLines.length > 0
    ? `\n\n📸 Image previews:\n${imageLines.join("\n\n")}`
    : "");

setMessages((prev) => [...prev, { role: "assistant", content: fullMsg }]);

      return { ordered, routeInfo: { distanceKm, travelTimeStr }, geojson };
    } catch (err) {
      console.error("weatherSmartOptimize error:", err);
      toast({ title: "Optimization failed", description: "Could not compute optimized route.", variant: "destructive" });
      return null;
    }
  }, [fetchWeatherMaxPop, geocodePlace, searchMarker, toast]);

  // ---------- Backend chat call ----------
  const callChat = async (history: Message[], userMessage: Message) => {
    setIsLoading(true);
    const CHAT_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/karnataka-bot`;

    try {
      const resp = await fetch(CHAT_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}`,
        },
        body: JSON.stringify({ messages: [...history, userMessage] }),
      });

      if (!resp.ok) {
        const errBody = await resp.json().catch(() => null);
        const msg = errBody?.error || `HTTP ${resp.status}`;
        throw new Error(msg);
      }

      const data = await resp.json();
      const assistantText = data?.answer ?? "I couldn't generate a response.";
      setMessages((prev) => [...prev, { role: "assistant", content: assistantText }]);
    } catch (err) {
      console.error("callChat error:", err);
      toast({ title: "Chat error", description: (err as Error).message || "Unknown error", variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  // ---------- Helper: extract short place names and auto-optimize ----------
  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!input.trim()) return;
    const typed = input.trim();
    const userMsg: Message = { role: "user", content: typed };
    // optimistic add
    setMessages((prev) => [...prev, userMsg]);
    setInput("");

    // ------------------- FULL LOCATION EXTRACTION PIPELINE -------------------

    // Method 1: Regex direct location (for weather-like queries)
    let locationFromRegex = extractLocationRegex(typed);

    // Method 3: Weather intent check
    const weatherIntent = hasWeatherIntent(typed);

    // Fall back to your older multi-place extractor
    let tokens = extractPlacesFromText(typed);

    // CASE 1: Regex extracted a clean single place and there are no tokens — prefer regex result
    if (locationFromRegex && tokens.length === 0) {
      // geocode regex place to obtain coordinates and drop marker
      const gGeo = await geocodePlace(locationFromRegex);
      if (gGeo) {
        tokens = [gGeo.label ?? locationFromRegex];

        // set search marker and fly to it
        setSearchMarker({ lat: gGeo.lat, lng: gGeo.lng, label: gGeo.label });
        try {
          if (mapRef.current) {
            mapRef.current.flyTo([gGeo.lat, gGeo.lng], 12, { duration: 1.0 });
          }
        } catch (err) {
          // ignore map animation errors
        }

        // fetch weather for that location and inform user
        const w = await fetchWeatherMaxPop(gGeo.lat, gGeo.lng);
        const pop = Math.round((w.maxPop ?? 0) * 100);
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: `🌦️ Weather at ${gGeo.label?.split(",")[0] ?? locationFromRegex}: Rain probability next 12h — ${pop}%` },
        ]);
      } else {
        // couldn't geocode regex result - still keep token as text so backend gets it
        tokens = [locationFromRegex];
      }
    }

    // CASE 2: Weather intent present but no place → use reverse geocoding fallback
    if (weatherIntent && tokens.length === 0 && !locationFromRegex) {
      const fallback = await reverseGeocodeFree(typed);
      if (fallback) {
        tokens = [fallback.label];
        // set search marker so map centers on detected place
        setSearchMarker({ lat: fallback.lat, lng: fallback.lng, label: fallback.label });
        try {
          if (mapRef.current) {
            mapRef.current.flyTo([fallback.lat, fallback.lng], 12, { duration: 1.0 });
          }
        } catch (err) {
          // ignore
        }

        const w = await fetchWeatherMaxPop(fallback.lat, fallback.lng);
        const pop = Math.round((w.maxPop ?? 0) * 100);

        setMessages(prev => [
          ...prev,
          {
            role: "assistant",
            content: `🌦️ Weather at ${fallback.label}: Rain probability next 12h — ${pop}%`
          }
        ]);
      }
    }

    // If tokens found, attempt weather-smart optimize automatically (Option A)
    if (tokens.length > 0) {
      // Geocode tokens; if only one token, we geocode and set searchMarker and fetch weather
      if (tokens.length === 1) {
        const g = await geocodePlace(tokens[0]);
        if (g) {
          // If we already set searchMarker above, this will just overwrite with same coords; that's fine.
          setSearchMarker({ lat: g.lat, lng: g.lng, label: g.label });
          try {
            if (mapRef.current) {
              mapRef.current.flyTo([g.lat, g.lng], 12, { duration: 1.0 });
            }
          } catch (err) {
            // ignore
          }
          // fetch weather for single place (so user sees weather message)
          const w = await fetchWeatherMaxPop(g.lat, g.lng);
          const pop = Math.round((w.maxPop ?? 0) * 100);
         const placeNameShort = g.label?.split(",")[0] ?? tokens[0];
const weatherMsg = `🌤️ ${placeNameShort} — Rain next 12h: ${pop}%`;

/// Unsplash images
const images = await fetchUnsplashImages(placeNameShort);

let imgBlock = "";
if (images.length > 0) {
  imgBlock = images.map((url) => `🖼️ ${url}`).join("\n");
}

setMessages((prev) => [
  ...prev,
  {
    role: "assistant",
    content: weatherMsg + (imgBlock ? `\n\n📸 Popular images:\n${imgBlock}` : "")
  }
]);

        } else {
          // could not geocode single token — tell the user
          setMessages((prev) => [...prev, { role: "assistant", content: `I couldn't find location for "${tokens[0]}".` }]);
        }
      } else {
        // Multiple places: run full weather-smart optimization
        await weatherSmartOptimize(tokens, searchMarker ? { lat: searchMarker.lat, lng: searchMarker.lng } : null);
      }
    }

    // Always send full message to backend chat
    await callChat(messagesRef.current, userMsg);
  };

  const resetRoute = () => {
    setClickMarker(null);
    setRouteGeoJson(null);
    setRouteInfo(null);
  };

  // external map-coordinate listener (optional)
  useEffect(() => {
    const handler = (ev: any) => {
      if (!ev?.detail) return;
      const { lat, lng } = ev.detail;
      if (typeof lat === "number" && typeof lng === "number" && isFinite(lat) && isFinite(lng)) {
        setClickMarker({ lat, lng });
        if (searchMarker) {
          fetchOsrmAndShowRoute(searchMarker.lat, searchMarker.lng, lat, lng);
        }
      }
    };
    window.addEventListener("map-coordinate", handler);
    return () => window.removeEventListener("map-coordinate", handler);
  }, [searchMarker, fetchOsrmAndShowRoute]);

  return (
    <div className="flex flex-col h-full font-[Poppins]">
      {/* MAP */}
      <div className="h-72 w-full mb-4 rounded-md overflow-hidden shadow">
        <MapContainer
          center={searchMarker ? [searchMarker.lat, searchMarker.lng] : DEFAULT_CENTER}
          zoom={searchMarker ? 12 : 7}
          style={{ height: "100%", width: "100%" }}
          whenCreated={(mapInstance) => {
            mapRef.current = mapInstance;
          }}
        >
          <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />

          <MapClickHandler />

          {clickMarker && (
            <Marker position={[clickMarker.lat, clickMarker.lng]} icon={blueIcon}>
              <Popup>
                {`Clicked: ${clickMarker.lat.toFixed(6)}, ${clickMarker.lng.toFixed(6)}`}
              </Popup>
            </Marker>
          )}

          {searchMarker && (
            <Marker position={[searchMarker.lat, searchMarker.lng]} icon={redIcon}>
              <Popup>{searchMarker.label ?? `Searched: ${searchMarker.lat}, ${searchMarker.lng}`}</Popup>
            </Marker>
          )}

          {routeGeoJson ? (
            <GeoJSON data={routeGeoJson} style={{ color: "#2563eb", weight: 4, opacity: 0.9 }} />
          ) : (
            routeInfo && clickMarker && searchMarker && (
              <Polyline positions={[[searchMarker.lat, searchMarker.lng], [clickMarker.lat, clickMarker.lng]]} color="blue" weight={3} />
            )
          )}
        </MapContainer>
      </div>

      {/* MESSAGES */}
      <div className="flex-1 overflow-y-auto px-4 py-6 space-y-4">
        {messages.length === 0 ? (
          <div className="max-w-2xl mx-auto space-y-6 mt-8">
            <div className="text-center space-y-2">
              <h2 className="text-2xl font-bold bg-gradient-to-r from-primary via-secondary to-accent bg-clip-text text-transparent">
                Chat with your travel assistant
              </h2>
              <p className="text-muted-foreground">Discover Karnataka with your AI travel assistant</p>
            </div>
            <SuggestedQuestions onQuestionClick={(q) => setInput(q)} />
          </div>
        ) : (
          messages.map((m, i) => <ChatMessage key={i} role={m.role} content={m.content} />)
        )}

        {/* Route info */}
        {routeInfo && (
          <div className="max-w-3xl mx-auto w-full p-3 rounded-md bg-muted/80 border">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm text-muted-foreground">Route summary</div>
                <div className="font-medium">
                  {routeInfo.distanceKm.toFixed(2)} km — {routeInfo.travelTimeStr}{" "}
                  <span className="text-sm text-muted-foreground">(if travelling at ~50 km/hr)</span>
                </div>
              </div>
              <div className="flex gap-2">
                <Button onClick={resetRoute} size="sm">Reset</Button>
              </div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* INPUT */}
      <div className="border-t bg-background/95 backdrop-blur p-4">
        <form onSubmit={(e) => handleSubmit(e)} className="max-w-3xl mx-auto flex gap-2">
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Type place name or message"
            disabled={isLoading}
            className="flex-1"
          />
          <Button type="submit" disabled={isLoading || !input.trim()} size="icon">
            {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </form>
      </div>
    </div>
  );
};

export default ChatInterface;
