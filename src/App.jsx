import React, { useState, useEffect, useRef } from 'react';
import { AlertCircle, CheckCircle2, MapPin, Activity, Smartphone, Monitor, X, Globe, ShieldAlert, Navigation } from 'lucide-react';
import { findNearestRoad, snapToRoad } from './geoUtils';

let leafletPromise = null;
const loadLeaflet = () => {
  if (window.L) return Promise.resolve(window.L);
  if (leafletPromise) return leafletPromise;

  leafletPromise = new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    document.head.appendChild(link);

    const script = document.createElement('script');
    script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    script.onload = () => resolve(window.L);
    script.onerror = reject;
    document.head.appendChild(script);
  });
  return leafletPromise;
};

// Recentered so the real span of anchored roads (Tubod south -> Upper Hinaplanon)
// fits comfortably in view.
const ILIGAN_CENTER = [8.2320, 124.2480];

// Brand mark: a droplet-over-wave glyph (flood/hazard motif), drawn purely in
// currentColor so it can sit on light or dark headers. Paired with a two-line
// wordmark (name + spelled-out acronym), mirroring the NOAH lockup style:
// icon left, stacked text right, small-caps tracking on the descriptor line.
const GakitMark = ({ className = 'w-8 h-8' }) => (
  <svg viewBox="0 0 40 40" className={className} fill="none" xmlns="http://www.w3.org/2000/svg">
    <path
      d="M20 5c-5.2 5.6-8.5 10.1-8.5 14.2a8.5 8.5 0 0 0 17 0C28.5 15.1 25.2 10.6 20 5z"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinejoin="round"
      fill="none"
    />
    <path
      d="M4 27c2.6-3 5-3 7.6 0s5 3 7.6 0 5-3 7.6 0 5 3 7.6 0"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      fill="none"
    />
  </svg>
);

const GakitLockup = ({
  markClassName = 'w-8 h-8 text-white',
  nameClass = 'text-white',
  subClass = 'text-slate-400',
  dividerClass = 'border-slate-600',
  subWidthClass = 'max-w-[220px]',
}) => (
  <div className="inline-flex items-center gap-3">
    <GakitMark className={`${markClassName} shrink-0`} />
    <span className={`font-extrabold text-lg tracking-tight leading-none whitespace-nowrap ${nameClass}`}>GAKIT</span>
    <span className={`hidden sm:block self-stretch border-l ${dividerClass}`} />
    <div className={`text-[9px] sm:text-[10px] font-semibold uppercase tracking-wider leading-snug ${subClass} ${subWidthClass}`}>
      Geohazard Assessment &amp; Knowledge Integration Tool
    </div>
  </div>
);

const MAP_POPUP_OPTIONS = {
  autoClose: false,
  closeOnClick: false,
  maxWidth: 180,
  className: 'gakit-map-popup',
};

// --------------------------------------------------------------------------
// Road coordinates below are anchored to real, geocoded points along each
// named street in Iligan City (verified via Google Places), then connected
// with short interpolated waypoints only where two anchors are far apart.
// Roads now actually meet at shared junctions instead of floating past
// each other:
//   - Pala-o Market   (8.2271, 124.2431) -> junction of R1 / R3 / R5
//   - Tubod Bridge     (8.2196, 124.2418) -> junction of R3 / R5
//   - Bonifacio Ave pt (8.2419, 124.2482) -> junction of R1 / R4
// --------------------------------------------------------------------------
const INITIAL_ROADS = [
  {
    id: 'r1',
    name: 'A. Bonifacio Ave (National Highway)',
    // NOTE: still straight-line interpolation between geocoded points, not
    // true OSM way geometry (Overpass/Nominatim/OSM API are robots-blocked
    // from this environment). Tightened using two points confirmed to sit
    // directly ON Bonifacio Ave (Solana District's address is literally
    // "Andres Bonifacio Ave") plus the Balite Drive cross-street near its
    // northern stretch. Still an approximation, not pixel-perfect.
    coords: [
      [8.2271, 124.2431], // Pala-o Market (shared junction with r3, r5)
      [8.2367, 124.2438], // Solana District — address is "Andres Bonifacio Ave"
      [8.2419, 124.2482], // Andres Bonifacio Avenue (geocoded)
      [8.2435, 124.2453], // Balite Drive — cross-street near Bonifacio Ave's north end
    ],
    status: 'safe',
  },
  {
    id: 'r2',
    name: 'Quezon Avenue (Poblacion)',
    coords: [
      [8.2296, 124.2338], // Quezon Ave (geocoded)
      [8.2260, 124.2350], // interpolated through downtown grid
      [8.2217, 124.2411], // Shell, Roxas Ave (geocoded) - ties into downtown corridor
    ],
    status: 'safe',
  },
  {
    id: 'r3',
    name: 'M. Badelles St (Pala-o to Tubod)',
    coords: [
      [8.2271, 124.2431], // Pala-o Market (shared junction with r1, r5)
      [8.2290, 124.2378], // Mariano Badelles St (geocoded)
      [8.2245, 124.2395], // interpolated
      [8.2196, 124.2418], // Tubod Bridge (shared junction with r5)
    ],
    status: 'safe',
  },
  {
    id: 'r4',
    name: 'Hinaplanon Road (Riverside)',
    coords: [
      [8.2419, 124.2482], // Bonifacio Ave (shared junction with r1)
      [8.2426, 124.2540], // interpolated
      [8.2466, 124.2596], // Hinaplanon Barangay Hall (geocoded)
      [8.2558, 124.2692], // Upper Hinaplanon Health Center (geocoded)
    ],
    status: 'safe',
  },
  {
    id: 'r5',
    name: 'Roxas Avenue (Tubod Crossing)',
    coords: [
      [8.2125, 124.2457], // Tubod, south side (geocoded)
      [8.2196, 124.2418], // Tubod Bridge (geocoded, shared junction with r3)
      [8.2217, 124.2411], // Shell, Roxas Ave (geocoded, shared junction with r2)
      [8.2271, 124.2431], // Pala-o Market (shared junction with r1, r3)
    ],
    status: 'safe',
  },
];

// Report pins now sit ON the roads they claim to reference.
const INITIAL_REPORTS = [
  { id: 1, lat: 8.2466, lng: 124.2596, depth: 'Waist Deep', status: 'Verified', time: '10:42 AM', locationName: 'Hinaplanon Road' },
  { id: 2, lat: 8.2196, lng: 124.2418, depth: 'Ankle Deep', status: 'Verified', time: '10:15 AM', locationName: 'Tubod Highway' }
];

function LeafletMap({ roads, reports, draftLocation, interactive, onMapClick, mapCenter }) {
  const mapRef = useRef(null);
  const mapInstance = useRef(null);
  const layersRef = useRef({ roads: null, markers: null, draft: null });
  const onMapClickRef = useRef(onMapClick);
  const openPopupRef = useRef(null);
  const hasAutoOpenedRef = useRef(false);
  const [mapReady, setMapReady] = useState(false);

  const bindPersistentPopup = (layer, content, popupKey) => {
    const L = window.L;
    if (!L) return;

    layer._gakitPopupKey = popupKey;
    layer.bindPopup(content, MAP_POPUP_OPTIONS);
    layer.off('click');
    layer.on('click', (e) => {
      L.DomEvent.stopPropagation(e);
      openPopupRef.current = popupKey;
      layer.openPopup();
    });
    layer.on('popupclose', () => {
      const open = openPopupRef.current;
      if (open?.kind === popupKey.kind && open?.id === popupKey.id) {
        openPopupRef.current = null;
      }
    });
  };

  const findLayerByPopupKey = (layerGroup, popupKey) => {
    let match = null;
    layerGroup.eachLayer((layer) => {
      const key = layer._gakitPopupKey;
      if (key?.kind === popupKey.kind && key?.id === popupKey.id) {
        match = layer;
      }
    });
    return match;
  };

  // Keep the click handler reference fresh without triggering effect re-runs
  useEffect(() => {
    onMapClickRef.current = onMapClick;
  }, [onMapClick]);

  // Phase 1: Initialize the map ONLY once
  useEffect(() => {
    let isMounted = true;
    
    loadLeaflet().then(L => {
      if (!isMounted || !mapRef.current) return;
      if (mapInstance.current) return; // Prevent double initialization

      const map = L.map(mapRef.current, { zoomControl: !interactive }).setView(ILIGAN_CENTER, 13);
      L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
        attribution: '© OpenStreetMap'
      }).addTo(map);

      layersRef.current.roads = L.layerGroup().addTo(map);
      layersRef.current.markers = L.layerGroup().addTo(map);
      layersRef.current.draft = L.layerGroup().addTo(map);

      // Attach universal click listener
      map.on('click', (e) => {
        if (interactive && onMapClickRef.current) {
          onMapClickRef.current(e.latlng);
        }
      });

      mapInstance.current = map;
      setMapReady(true);
    });

    return () => {
      isMounted = false;
      if (mapInstance.current) {
        mapInstance.current.remove();
        mapInstance.current = null;
      }
      setMapReady(false);
      hasAutoOpenedRef.current = false;
    };
  }, [interactive]); // Only re-run if interactivity fundamentally changes

  // Phase 1.5: Pan map smoothly when geolocation finds the user
  useEffect(() => {
    if (mapInstance.current && mapCenter) {
      mapInstance.current.flyTo(mapCenter, 16, { animate: true, duration: 1.5 });
    }
  }, [mapCenter]);

  // Phase 2: Update roads and report markers (not draft pin — avoids wiping open popups)
  useEffect(() => {
    if (!mapReady || !mapInstance.current || !window.L) return;
    const L = window.L;
    const { roads: roadLayer, markers: markerLayer } = layersRef.current;
    if (!roadLayer || !markerLayer) return;

    roadLayer.clearLayers();
    markerLayer.clearLayers();

    // Render Roads
    roads.forEach(road => {
      const color = road.status === 'flooded' ? '#ef4444' : '#22c55e';
      const polyline = L.polyline(road.coords, { color, weight: 6, opacity: 0.8 }).addTo(roadLayer);
      bindPersistentPopup(
        polyline,
        `<div class="gakit-popup-body"><strong>${road.name}</strong><span>Status: ${road.status.toUpperCase()}</span></div>`,
        { kind: 'road', id: road.id }
      );
    });

    // Helper to create clean circular pins
    const createIcon = (color) => L.divIcon({
      className: 'custom-pin',
      html: `<div style="background-color: ${color}; width: 16px; height: 16px; border-radius: 50%; border: 3px solid white; box-shadow: 0 2px 4px rgba(0,0,0,0.5);"></div>`,
      iconSize: [16, 16],
      iconAnchor: [8, 8]
    });

    // Render Verified and Pending Reports
    reports.forEach(report => {
      const color = report.status === 'Verified' ? '#ef4444' : '#eab308';
      const marker = L.marker([report.lat, report.lng], { icon: createIcon(color) }).addTo(markerLayer);
      bindPersistentPopup(
        marker,
        `<div class="gakit-popup-body"><strong>${report.depth}</strong><span>Status: ${report.status}</span><span>Time: ${report.time}</span></div>`,
        { kind: 'report', id: report.id }
      );
    });

    // Restore whichever popup was open before the layer refresh
    const openPopup = openPopupRef.current;
    if (openPopup) {
      const layerToReopen =
        findLayerByPopupKey(roadLayer, openPopup) ||
        findLayerByPopupKey(markerLayer, openPopup);

      if (layerToReopen) {
        layerToReopen.openPopup();
      } else {
        openPopupRef.current = null;
      }
    } else if (!hasAutoOpenedRef.current && reports.length > 0) {
      hasAutoOpenedRef.current = true;
      markerLayer.eachLayer((layer) => layer.openPopup());
      openPopupRef.current = { kind: 'report', id: reports[0].id };
    }
  }, [roads, reports, mapReady]);

  // Phase 3: Draft pin only — separate so map taps don't destroy open popups
  useEffect(() => {
    if (!mapReady || !mapInstance.current || !window.L) return;
    const L = window.L;
    const draftLayer = layersRef.current.draft;
    if (!draftLayer) return;

    draftLayer.clearLayers();

    if (!draftLocation) return;

    const createIcon = (color) => L.divIcon({
      className: 'custom-pin',
      html: `<div style="background-color: ${color}; width: 16px; height: 16px; border-radius: 50%; border: 3px solid white; box-shadow: 0 2px 4px rgba(0,0,0,0.5);"></div>`,
      iconSize: [16, 16],
      iconAnchor: [8, 8]
    });

    L.marker([draftLocation.lat, draftLocation.lng], { icon: createIcon('#3b82f6') })
      .addTo(draftLayer);
  }, [draftLocation, mapReady]);

  return <div ref={mapRef} style={{ width: '100%', height: '100%', zIndex: 0 }} />;
}

// Helper Component for the Floating Brgy Status
const FloatingBrgyStatus = ({ reports }) => {
  const latestVerified = reports.find(r => r.status === 'Verified');
  if (!latestVerified) return null;
  return (
    <div className="absolute top-4 left-4 bg-white/95 backdrop-blur px-3 py-2 rounded-lg shadow-md border border-slate-200 z-[1000] flex flex-col gap-1 pointer-events-none">
      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Latest Verified Hazard</span>
      <div className="text-xs font-semibold text-slate-800 flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse"></span>
        {latestVerified.locationName}: {latestVerified.depth}
      </div>
    </div>
  );
};

export default function App() {
  const [activeTab, setActiveTab] = useState('mobile');
  const [reports, setReports] = useState(INITIAL_REPORTS);
  const [roads, setRoads] = useState(INITIAL_ROADS);
  const [draftLocation, setDraftLocation] = useState(null);
  const [selectedDepth, setSelectedDepth] = useState('');
  const [toast, setToast] = useState(null);
  const [mapCenter, setMapCenter] = useState(null);
  const [isLocating, setIsLocating] = useState(false);

  // Helper to show modern notification toast
  const showToast = (message) => {
    setToast(message);
    setTimeout(() => setToast(null), 3000);
  };

  // Trigger browser's native geolocation API
  const handleGeolocate = () => {
    setIsLocating(true);
    if (!navigator.geolocation) {
      showToast("Geolocation is not supported by your browser.");
      setIsLocating(false);
      return;
    }
    
    showToast("Acquiring GPS location...");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        setDraftLocation({ lat, lng });
        setMapCenter([lat, lng]); // Triggers map flyTo effect
        setIsLocating(false);
      },
      (error) => {
        showToast("Unable to retrieve location. Please check browser permissions.");
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  // Simulating Citizen Report Submission
  const handleCitizenSubmit = () => {
    if (!draftLocation || !selectedDepth) return;
    
    const newReport = {
      id: Date.now(),
      lat: draftLocation.lat,
      lng: draftLocation.lng,
      depth: selectedDepth,
      status: 'Pending',
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      locationName: `GPS: ${draftLocation.lat.toFixed(4)}, ${draftLocation.lng.toFixed(4)}`
    };
    
    setReports([newReport, ...reports]);
    setDraftLocation(null);
    setSelectedDepth('');
    showToast("Report sent to Command Center for verification!");
  };

  // Verify report and flood the nearest road segment (map-matched to report GPS)
  const handleVerify = (reportId) => {
    const report = reports.find((r) => r.id === reportId);
    if (!report) return;

    const match = findNearestRoad(report.lat, report.lng, roads);
    if (!match) {
      showToast('No nearby road found for this report.');
      return;
    }

    const { road, distanceMeters } = match;
    const snapped = snapToRoad(report.lat, report.lng, road);

    setReports(
      reports.map((r) =>
        r.id === reportId
          ? {
              ...r,
              status: 'Verified',
              lat: snapped.lat,
              lng: snapped.lng,
              locationName: road.name,
            }
          : r
      )
    );

    setRoads(roads.map((r) => (r.id === road.id ? { ...r, status: 'flooded' } : r)));

    const distanceLabel =
      distanceMeters < 1000
        ? `${Math.round(distanceMeters)} m`
        : `${(distanceMeters / 1000).toFixed(1)} km`;

    showToast(`Verified on ${road.name} (${distanceLabel} from pin).`);
  };

  const handleCancelDraft = () => {
    setDraftLocation(null);
    setSelectedDepth('');
  };

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col font-sans relative">
      
      {/* Toast Notification Layer */}
      {toast && (
        <div className="fixed top-20 right-6 bg-slate-900 text-white px-5 py-3 rounded-lg shadow-2xl z-[9999] flex items-center gap-3 border border-slate-700 animate-in slide-in-from-top-4 fade-in duration-300">
          <CheckCircle2 size={18} className="text-emerald-400" />
          <span className="font-medium text-sm">{toast}</span>
        </div>
      )}

      {/* HEADER / NAVIGATION */}
      <header className="bg-slate-900 text-white p-4 shadow-md flex flex-wrap justify-between items-center z-20 relative gap-4">
        <div className="flex items-center">
          <GakitLockup
            markClassName="w-8 h-8 text-blue-400"
            nameClass="text-white"
            subClass="text-slate-400"
            dividerClass="border-slate-600"
            subWidthClass="max-w-[220px]"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setActiveTab('mobile')} className={`px-4 py-2 rounded flex items-center gap-2 transition-colors text-sm font-medium ${activeTab === 'mobile' ? 'bg-blue-600' : 'bg-slate-800 hover:bg-slate-700'}`}>
            <Smartphone size={16} /> 1. Citizen Mobile
          </button>
          <button onClick={() => setActiveTab('web')} className={`px-4 py-2 rounded flex items-center gap-2 transition-colors text-sm font-medium ${activeTab === 'web' ? 'bg-indigo-600' : 'bg-slate-800 hover:bg-slate-700'}`}>
            <Globe size={16} /> 2. Citizen Web App
          </button>
          <button onClick={() => setActiveTab('command')} className={`px-4 py-2 rounded flex items-center gap-2 transition-colors text-sm font-medium ${activeTab === 'command' ? 'bg-emerald-600' : 'bg-slate-800 hover:bg-slate-700'}`}>
            <ShieldAlert size={16} /> 3. Command Center
          </button>
        </div>
      </header>

      {/* MAIN CONTENT AREA */}
      <main className="flex-1 p-4 md:p-8 flex justify-center items-center overflow-hidden">
        
        {/* VIEW 1: CITIZEN MOBILE APP */}
        {activeTab === 'mobile' && (
          <div className="bg-white w-full max-w-[375px] h-[650px] md:h-[700px] rounded-[40px] shadow-2xl border-[8px] border-slate-900 overflow-hidden flex flex-col relative animate-in fade-in zoom-in-95 duration-300">
            <div className="bg-blue-600 text-white p-4 text-center z-10 shadow-md">
              <div className="flex items-center justify-center gap-2.5">
                <GakitLockup
                  markClassName="w-7 h-7 text-white"
                  nameClass="text-white"
                  subClass="text-blue-100"
                  dividerClass="border-blue-300"
                  subWidthClass="max-w-[150px] text-left"
                />
              </div>
              <p className="text-xs opacity-90 mt-2">Tap the map to report flooding or use your GPS location</p>
            </div>
            
            <div className="flex-1 relative z-0">
              <LeafletMap 
                roads={roads} 
                reports={reports} 
                draftLocation={draftLocation} 
                interactive={true} 
                onMapClick={(latlng) => setDraftLocation(latlng)} 
                mapCenter={mapCenter}
              />
              <FloatingBrgyStatus reports={reports} />
              
              {}
              <button
                onClick={handleGeolocate}
                disabled={isLocating}
                className="absolute top-20 right-4 z-[1000] bg-white p-3 rounded-full shadow-[0_4px_12px_rgba(0,0,0,0.15)] border border-slate-200 text-blue-600 hover:bg-blue-50 transition-colors disabled:opacity-70"
                title="Use My GPS Location"
              >
                <Navigation size={20} className={isLocating ? "animate-pulse text-slate-400" : ""} />
              </button>
            </div>

            {/* Bottom Sheet for Data Entry */}
            <div className={`absolute bottom-0 w-full bg-white rounded-t-2xl shadow-[0_-4px_15px_rgba(0,0,0,0.1)] p-5 transition-transform duration-300 z-10 ${draftLocation ? 'translate-y-0' : 'translate-y-[120%]'}`}>
              <button onClick={handleCancelDraft} className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 bg-slate-100 rounded-full p-1 transition-colors">
                <X size={18} />
              </button>
              <div className="w-12 h-1.5 bg-slate-200 rounded-full mx-auto mb-4"></div>
              <h3 className="font-bold text-slate-800 mb-3 text-center">Select Water Depth</h3>
              <div className="grid grid-cols-2 gap-2 mb-4">
                {['Ankle Deep', 'Knee Deep', 'Waist Deep', 'Impassable'].map(depth => (
                  <button 
                    key={depth}
                    onClick={() => setSelectedDepth(depth)}
                    className={`py-2 px-1 text-sm rounded font-semibold border transition-all ${selectedDepth === depth ? 'bg-red-500 text-white border-red-500 shadow-inner' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}`}
                  >
                    {depth}
                  </button>
                ))}
              </div>
              <button 
                onClick={handleCitizenSubmit}
                disabled={!selectedDepth}
                className="w-full bg-blue-600 disabled:bg-slate-300 disabled:cursor-not-allowed text-white py-3 rounded-lg font-bold flex items-center justify-center gap-2 transition-colors"
              >
                <MapPin size={18} /> Submit Report
              </button>
            </div>
          </div>
        )}

        {/* VIEW 2: CITIZEN WEB APP */}
        {activeTab === 'web' && (
          <div className="w-full max-w-5xl h-[600px] md:h-[700px] bg-white rounded-xl shadow-2xl overflow-hidden border border-slate-300 relative animate-in fade-in zoom-in-95 duration-300 flex flex-col">
            <div className="bg-indigo-600 text-white p-4 z-10 shadow-md flex justify-between items-center px-6">
              <GakitLockup
                markClassName="w-8 h-8 text-white"
                nameClass="text-white"
                subClass="text-indigo-100"
                dividerClass="border-indigo-300"
                subWidthClass="max-w-[220px]"
              />
              <p className="text-sm opacity-90 hidden md:block">Click on the map to report flooding or use your GPS location</p>
            </div>

            <div className="flex-1 relative z-0">
              <LeafletMap 
                roads={roads} 
                reports={reports} 
                draftLocation={draftLocation} 
                interactive={true} 
                onMapClick={(latlng) => setDraftLocation(latlng)} 
                mapCenter={mapCenter}
              />
              <FloatingBrgyStatus reports={reports} />
              
              {}
              <button
                onClick={handleGeolocate}
                disabled={isLocating}
                className="absolute top-20 right-6 z-[1000] bg-white p-3 rounded-full shadow-[0_4px_12px_rgba(0,0,0,0.15)] border border-slate-200 text-indigo-600 hover:bg-indigo-50 transition-colors disabled:opacity-70"
                title="Use My GPS Location"
              >
                <Navigation size={20} className={isLocating ? "animate-pulse text-slate-400" : ""} />
              </button>
              
              {/* Floating Web Modal for Data Entry */}
              {draftLocation && (
                <div className="absolute bottom-6 left-6 w-80 bg-white rounded-xl shadow-[0_10px_30px_rgba(0,0,0,0.15)] p-5 z-[1000] border border-slate-200 animate-in slide-in-from-bottom-4 fade-in duration-200">
                  <div className="flex justify-between items-center mb-4">
                    <h3 className="font-bold text-slate-800">Select Water Depth</h3>
                    <button onClick={handleCancelDraft} className="text-slate-400 hover:text-slate-600 bg-slate-100 rounded-full p-1 transition-colors">
                      <X size={18} />
                    </button>
                  </div>
                  
                  <p className="text-xs text-slate-500 mb-3">Selected Location: {draftLocation.lat.toFixed(4)}, {draftLocation.lng.toFixed(4)}</p>

                  <div className="grid grid-cols-2 gap-2 mb-4">
                    {['Ankle Deep', 'Knee Deep', 'Waist Deep', 'Impassable'].map(depth => (
                      <button 
                        key={depth}
                        onClick={() => setSelectedDepth(depth)}
                        className={`py-2 px-1 text-sm rounded font-semibold border transition-all ${selectedDepth === depth ? 'bg-red-500 text-white border-red-500 shadow-inner' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}`}
                      >
                        {depth}
                      </button>
                    ))}
                  </div>
                  <button 
                    onClick={handleCitizenSubmit}
                    disabled={!selectedDepth}
                    className="w-full bg-indigo-600 disabled:bg-slate-300 disabled:cursor-not-allowed text-white py-2.5 rounded-lg font-bold flex items-center justify-center gap-2 transition-colors"
                  >
                    <MapPin size={18} /> Submit to System
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* VIEW 3: COMMAND CENTER */}
        {activeTab === 'command' && (
          <div className="w-full max-w-6xl h-[650px] md:h-[750px] bg-slate-50 rounded-xl shadow-2xl flex flex-col md:flex-row overflow-hidden border border-slate-300 animate-in fade-in zoom-in-95 duration-300">
            
            {/* Sidebar Feed */}
            <div className="w-full md:w-80 bg-white border-r border-slate-200 flex flex-col z-10 shrink-0">
              <div className="p-5 border-b border-slate-200 bg-slate-50">
                <h2 className="font-bold text-slate-800 flex items-center gap-2"><Monitor size={20} className="text-emerald-600"/> Command Dashboard</h2>
                <p className="text-xs text-slate-500 mt-1 uppercase tracking-wider font-semibold">LGU Overview: Iligan City</p>
              </div>
              
              <div className="p-5 overflow-y-auto flex-1">
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-4 flex items-center justify-between">
                  Live Activity Feed
                  <span className="bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full text-[10px]">{reports.length} Total</span>
                </h3>
                
                <div className="space-y-3">
                  {reports.map(report => (
                    <div key={report.id} className={`p-3 rounded-lg border-l-4 shadow-sm bg-white border border-slate-100 ${report.status === 'Verified' ? 'border-l-emerald-500' : 'border-l-yellow-500'}`}>
                      <div className="flex justify-between items-start mb-1">
                        <span className="font-bold text-sm text-slate-800">{report.depth}</span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${report.status === 'Verified' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-yellow-50 text-yellow-700 border-yellow-200'}`}>{report.status}</span>
                      </div>
                      <p className="text-xs text-slate-600 truncate font-medium">{report.locationName}</p>
                      <p className="text-[11px] text-slate-400 mt-1.5 flex items-center gap-1"><AlertCircle size={10}/> {report.time}</p>
                      
                      {/* Interpolate Button for Pending Reports */}
                      {report.status === 'Pending' && (
                        <button 
                          onClick={() => handleVerify(report.id)} 
                          className="mt-3 w-full py-1.5 bg-purple-100 hover:bg-purple-200 text-purple-700 text-xs font-bold rounded border border-purple-200 transition-colors flex items-center justify-center gap-1"
                        >
                          <Activity size={12} /> Verify & Update Map
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
            
            {/* Main Command Map Area */}
            <div className="flex-1 relative z-0 min-h-[400px]">
              <LeafletMap 
                roads={roads} 
                reports={reports} 
                interactive={false} 
              />
              <FloatingBrgyStatus reports={reports} />
              
              {/* Overlay Legend */}
              <div className="absolute top-4 right-4 bg-white/95 backdrop-blur p-4 rounded-lg shadow-lg border border-slate-200 z-[1000]">
                <h4 className="text-xs font-bold text-slate-800 mb-3 uppercase tracking-wider border-b pb-2">Map Legend</h4>
                <div className="flex items-center gap-3 mb-2">
                  <div className="w-6 h-1.5 bg-green-500 rounded-full"></div> 
                  <span className="text-xs font-medium text-slate-600">Safe Road Segment</span>
                </div>
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-6 h-1.5 bg-red-500 rounded-full"></div> 
                  <span className="text-xs font-medium text-slate-600">Flooded Segment (Interpolated)</span>
                </div>
                <div className="h-px bg-slate-200 w-full mb-3"></div>
                <div className="flex items-center gap-3 mb-2">
                  <div className="w-3 h-3 bg-yellow-500 rounded-full border-2 border-white shadow-sm"></div> 
                  <span className="text-xs font-medium text-slate-600">Unverified Report</span>
                </div>
                <div className="flex items-center gap-3">
                  <div className="w-3 h-3 bg-red-500 rounded-full border-2 border-white shadow-sm"></div> 
                  <span className="text-xs font-medium text-slate-600">Verified Citizen Pin</span>
                </div>
              </div>
            </div>
          </div>
        )}

      </main>
    </div>
  );
}