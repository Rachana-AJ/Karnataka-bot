import React, { useState } from "react";
import { MapContainer, TileLayer, Marker, Popup, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";

// Fix default marker icon
const redMarker = new L.Icon({
  iconUrl:
    "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/images/marker-icon.png",
  iconSize: [25, 41],
  iconAnchor: [12, 41],
});

function FlyToLocation({ position }: { position: [number, number] | null }) {
  const map = useMap();

  if (position) {
    map.flyTo(position, 13); // zoom to city
  }

  return null;
}

export default function IndexPage() {
  const [query, setQuery] = useState("");
  const [markerPos, setMarkerPos] = useState<[number, number] | null>(null);

  // Search city
  const searchPlace = async () => {
    if (!query.trim()) return;

    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&q=${query}`
    );
    const data = await res.json();

    if (data.length === 0) {
      alert("Place not found");
      return;
    }

    const { lat, lon } = data[0];

    setMarkerPos([parseFloat(lat), parseFloat(lon)]);
  };

  return (
    <div style={{ height: "100vh", width: "100%" }}>
      {/* Search Box */}
      <div style={{ padding: "10px", background: "#fff", zIndex: 1000 }}>
        <input
          type="text"
          placeholder="Type a city name..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{
            padding: "8px",
            width: "250px",
            border: "1px solid #ccc",
            borderRadius: "6px",
            marginRight: "10px",
          }}
        />
        <button
          onClick={searchPlace}
          style={{
            padding: "8px 14px",
            background: "#2563eb",
            color: "white",
            border: "none",
            borderRadius: "6px",
            cursor: "pointer",
          }}
        >
          Search
        </button>
      </div>

      {/* Map */}
      <MapContainer
        center={[12.9716, 77.5946]} // default: Bangalore
        zoom={7}
        style={{ height: "100%", width: "100%" }}
      >
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; OpenStreetMap contributors'
        />

        {/* Auto fly to searched location */}
        <FlyToLocation position={markerPos} />

        {/* Draw marker */}
        {markerPos && (
          <Marker position={markerPos} icon={redMarker}>
            <Popup>Searched Place</Popup>
          </Marker>
        )}
      </MapContainer>
    </div>
  );
}
