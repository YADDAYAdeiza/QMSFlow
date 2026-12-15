"use client";

import React, { useState, useEffect, useMemo } from "react";
import dynamic from "next/dynamic";
import "leaflet/dist/leaflet.css";

const MapContainer = dynamic(() => import("react-leaflet").then(m => m.MapContainer), { ssr: false });
const TileLayer = dynamic(() => import("react-leaflet").then(m => m.TileLayer), { ssr: false });
const Marker = dynamic(() => import("react-leaflet").then(m => m.Marker), { ssr: false });
const Popup = dynamic(() => import("react-leaflet").then(m => m.Popup), { ssr: false });

// NAFDAC HQ Reference Hub (Abuja, Nigeria) for international travel distance calculations
const NAFDAC_HQ_LAT = 9.05785;
const NAFDAC_HQ_LNG = 7.49508;

// Helper function to calculate great-circle distance in kilometers (Haversine formula)
const calculateDistanceKm = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const R = 6371; // Earth radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
};

// Helper to determine transport mode and logistics context based on distance & country
const getTravelLogistics = (distanceKm: number, country: string) => {
  if (distanceKm > 500) {
    return {
      mode: "✈️ International Air Travel + Ground Transfer",
      transitNote: `Long-haul flight required from NIB/LOS to primary international airport in ${country}, followed by secure corporate ground transfer.`,
      estimatedHours: Math.round(distanceKm / 750 + 3)
    };
  } else if (distanceKm > 50) {
    return {
      mode: "🚗 Regional Inter-City Transit / Domestic Flight",
      transitNote: "Regional transit via connecting domestic flight or chartered executive road transport.",
      estimatedHours: Math.round(distanceKm / 80 + 1)
    };
  } else {
    return {
      mode: "🚐 Local Ground Shuttle / Chauffeur",
      transitNote: "Short local transit distance from regional hotel or airport.",
      estimatedHours: Math.max(1, Math.round(distanceKm / 40))
    };
  }
};

// Helper to create custom colored Leaflet div icons
const createColoredIcon = (colorHex: string) => {
  if (typeof window === "undefined") return undefined;
  const L = require("leaflet");
  return L.divIcon({
    className: "custom-pin",
    html: `<div style="background-color: ${colorHex}; width: 24px; height: 24px; border-radius: 50%; border: 3px solid white; box-shadow: 0 4px 6px rgba(0,0,0,0.3);"></div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -12],
  });
};

interface LockedWorkflow {
  application_id: number;
  company_name: string;
  current_step_title: string;
}

interface Inspector {
  id: string;
  full_name: string;
  name?: string; // fallback mapping
  rank?: string;
  division?: string;
  directorate?: string;
  is_available: boolean;
  locked_workflows?: LockedWorkflow[];
}

interface ProductOption {
  id: string;
  name: string;
  classification: string | null;
  target_species: string | null;
  vmd_approved: boolean;
}

interface ProductLineOption {
  id: string;
  name: string;
  sterility_level: string;
  containment_category: string;
  is_dedicated_line: boolean;
  products: ProductOption[];
}

interface FacilityOption {
  id: string;
  name: string;
  address: string;
  country: string;
  latitude: number | null;
  longitude: number | null;
  facility_type: string;
  product_lines: ProductLineOption[];
}

interface Props {
  applicationId: string;
  initialUsers: Inspector[];
  initialFacilities: FacilityOption[];
}

export default function ScheduleConsoleClient({ applicationId, initialUsers = [], initialFacilities = [] }: Props) {
  // Facility & Product Line Filters
  const [selectedFacilityCountry, setSelectedFacilityCountry] = useState<string>("ALL");
  const [selectedFacilityDirectorate, setSelectedFacilityDirectorate] = useState<string>("ALL");
  const [selectedSterility, setSelectedSterility] = useState<string>("ALL");
  const [selectedContainment, setSelectedContainment] = useState<string>("ALL");
  const [selectedClassification, setSelectedClassification] = useState<string>("ALL");

  const [selectedFacilityId, setSelectedFacilityId] = useState<string>("");
  const [assignedFacilities, setAssignedFacilities] = useState<FacilityOption[]>([]);

  // Team Builder Form States (Role-separated)
  const [inspectionDate, setInspectionDate] = useState("");
  const [teamLeader, setTeamLeader] = useState("");
  const [coInspectors, setCoInspectors] = useState<string[]>([]);
  const [traineeInspectors, setTraineeInspectors] = useState<string[]>([]);

  // Inspector Focus State for the QMS Audit Sidebar
  const [focusedInspector, setFocusedInspector] = useState<Inspector | null>(null);

  const [dynamicCoords, setDynamicCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => {
    setIsMounted(true);
    const timer = setTimeout(() => {
      window.dispatchEvent(new Event("resize"));
    }, 250);
    return () => clearTimeout(timer);
  }, []);

  // Normalize inspectors data to match full_name and is_available properties
  const normalizedInspectors = useMemo(() => {
    return (initialUsers || []).map(u => ({
      ...u,
      full_name: u.full_name || u.name || "Unnamed Officer",
      is_available: u.is_available ?? true,
    }));
  }, [initialUsers]);

  const availableInspectors = useMemo(() => {
    return normalizedInspectors.filter(ins => ins.is_available);
  }, [normalizedInspectors]);

  // Dynamically extract unique countries across all facilities
  const availableCountries = useMemo(() => {
    const countries = new Set<string>();
    initialFacilities.forEach(f => {
      if (f.country) countries.add(f.country.trim());
    });
    return Array.from(countries);
  }, [initialFacilities]);

  // Dynamically extract unique product classifications across all facilities for the dropdown
  const availableClassifications = useMemo(() => {
    const classifications = new Set<string>();
    initialFacilities.forEach(f => {
      f.product_lines?.forEach(l => {
        l.products?.forEach(p => {
          if (p.classification) classifications.add(p.classification);
        });
      });
    });
    return Array.from(classifications);
  }, [initialFacilities]);

  const filteredFacilities = useMemo(() => {
    if (!Array.isArray(initialFacilities)) return [];
    return initialFacilities.filter(facility => {
      if (!facility) return false;
      
      const matchCountry = 
        selectedFacilityCountry === "ALL" || 
        (facility.country && facility.country.trim().toLowerCase() === selectedFacilityCountry.trim().toLowerCase());
        
      const matchDir = selectedFacilityDirectorate === "ALL" || (facility.facility_type && facility.facility_type.includes(selectedFacilityDirectorate));
      
      const matchSterility = selectedSterility === "ALL" || facility.product_lines?.some(l => l.sterility_level === selectedSterility);
      const matchContainment = selectedContainment === "ALL" || facility.product_lines?.some(l => l.containment_category === selectedContainment);
      const matchClassification = selectedClassification === "ALL" || facility.product_lines?.some(l => l.products?.some(p => p.classification === selectedClassification));

      return matchCountry && matchDir && matchSterility && matchContainment && matchClassification;
    });
  }, [initialFacilities, selectedFacilityCountry, selectedFacilityDirectorate, selectedSterility, selectedContainment, selectedClassification]);

  const activeFacility = useMemo(() => {
    if (!Array.isArray(filteredFacilities)) return null;
    return filteredFacilities.find(f => f?.id === selectedFacilityId) || assignedFacilities[0] || filteredFacilities[0] || initialFacilities[0] || null;
  }, [selectedFacilityId, assignedFacilities, filteredFacilities, initialFacilities]);

  useEffect(() => {
    let isMounted = true;
    
    if (activeFacility && (activeFacility.latitude == null || activeFacility.longitude == null) && activeFacility.address) {
      const addressQuery = encodeURIComponent(`${activeFacility.address}, ${activeFacility.country || ""}`);
      
      fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${addressQuery}&limit=1`, {
        headers: {
          'User-Agent': 'VMAP-Regulatory-Inspection-Console'
        }
      })
        .then(res => res.json())
        .then(data => {
          if (isMounted && data && data.length > 0) {
            setDynamicCoords({
              lat: parseFloat(data[0].lat),
              lng: parseFloat(data[0].lon)
            });
          } else {
            setDynamicCoords(null);
          }
        })
        .catch(() => {
          if (isMounted) setDynamicCoords(null);
        });
    } else {
      setDynamicCoords(null);
    }

    return () => {
      isMounted = false;
    };
  }, [activeFacility]);

  const centerLat = activeFacility?.latitude ?? dynamicCoords?.lat ?? 6.5244; 
  const centerLng = activeFacility?.longitude ?? dynamicCoords?.lng ?? 3.3792;

  // Calculate the 2 closest neighboring facilities from the filtered list
  const closestTwoFacilities = useMemo(() => {
    if (!activeFacility || !Array.isArray(filteredFacilities)) return [];
    
    const activeLat = activeFacility.latitude ?? dynamicCoords?.lat;
    const activeLng = activeFacility.longitude ?? dynamicCoords?.lng;
    
    if (activeLat == null || activeLng == null) return [];

    const scored = filteredFacilities
      .filter(f => f && f.id !== activeFacility.id && f.latitude != null && f.longitude != null)
      .map(f => {
        const latDiff = f.latitude! - activeLat;
        const lngDiff = f.longitude! - activeLng;
        const distance = Math.sqrt(latDiff * latDiff + lngDiff * lngDiff);
        return { facility: f, distance };
      });

    scored.sort((a, b) => a.distance - b.distance);
    return scored.slice(0, 2).map(item => item.facility);
  }, [activeFacility, filteredFacilities, dynamicCoords]);

  const handleCoInspectorToggle = (id: string) => {
    setCoInspectors(prev => 
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const handleTraineeToggle = (id: string) => {
    setTraineeInspectors(prev => {
      if (prev.includes(id)) {
        return prev.filter(item => item !== id);
      }
      if (prev.length >= 2) {
        alert("QMS Guardrail: A maximum of two (2) trainee inspectors can be attached to a single field group.");
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleAssignFacility = () => {
    const facility = initialFacilities.find(f => f?.id === selectedFacilityId);
    if (facility && !assignedFacilities.some(f => f?.id === facility.id)) {
      setAssignedFacilities([...assignedFacilities, facility]);
    }
  };

  const handleDeassignFacility = (id: string) => {
    setAssignedFacilities(assignedFacilities.filter(f => f?.id !== id));
  };

  // Compute travel info for active facility from HQ
  const activeTravelInfo = useMemo(() => {
    const dist = calculateDistanceKm(NAFDAC_HQ_LAT, NAFDAC_HQ_LNG, centerLat, centerLng);
    const logistics = getTravelLogistics(dist, activeFacility?.country || "International Hub");
    return { dist, ...logistics };
  }, [centerLat, centerLng, activeFacility]);

  const handleSubmitSchedule = async () => {
    if (!inspectionDate || !teamLeader) {
      alert("Validation Error: Inspection target date and a designated Team Leader are mandatory parameters.");
      return;
    }
    if (assignedFacilities.length === 0) {
      alert("Validation Error: Please add at least one target facility to the Batch Inspection Itinerary.");
      return;
    }

    setSubmitting(true);

    try {
      const inspectorPayload = [
        { inspectorId: teamLeader, role: "TEAM_LEADER" as const },
        ...coInspectors.map((id) => ({ inspectorId: id, role: "CO_INSPECTOR" as const })),
        ...traineeInspectors.map((id) => ({ inspectorId: id, role: "TRAINEE_INSPECTOR" as const })),
      ];

      const response = await fetch('/api/LocalInspectionReports/schedule/single', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          applicationId: Number(applicationId),
          scheduledDate: inspectionDate,
          inspectors: inspectorPayload,
          facilities: assignedFacilities.map(f => f.id),
        }),
      });

      const result = await response.json();
      if (!result.success && response.status !== 200) {
        throw new Error(result.error || 'Failed to update inspection schedule.');
      }
      
      alert("Foreign inspection batch schedule successfully committed and dispatched!");
    } catch (err: unknown) {
      if (err instanceof Error) {
        alert(`Submission Error: ${err.message}`);
      } else {
        alert('An unexpected error occurred during submission.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto flex flex-col lg:flex-row gap-6 p-6">
      
      {/* Left Column: Team Builder & Facility Filters */}
      <div className="flex-1 space-y-6">
        
        {/* Inspection Team Builder Card */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
          <h3 className="text-sm font-bold uppercase tracking-wider text-slate-800">
            👥 Inspection Team Builder (Role-Separated Matrix)
          </h3>

          {/* Date Selector */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Inspection Target Date</label>
            <input 
              type="date" 
              className="w-full text-xs border border-slate-300 rounded-lg p-2 bg-white"
              value={inspectionDate}
              onChange={(e) => setInspectionDate(e.target.value)}
            />
          </div>

          {/* Designated Team Leader Dropdown */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Designated Team Leader</label>
            <select 
              className="w-full text-xs border border-slate-300 rounded-lg p-2 bg-slate-50 focus:bg-white"
              value={teamLeader}
              onChange={(e) => {
                const newLeader = e.target.value;
                setTeamLeader(newLeader);
                // Automatically remove team leader from co-inspectors and trainees if selected there
                setCoInspectors(prev => prev.filter(id => id !== newLeader));
                setTraineeInspectors(prev => prev.filter(id => id !== newLeader));
              }}
            >
              <option value="">-- Select Active Team Leader --</option>
              {availableInspectors.map(ins => (
                <option key={ins.id} value={ins.id}>
                  {ins.full_name} ({ins.rank || ins.division?.toUpperCase() || 'STAFF'})
                </option>
              ))}
            </select>
          </div>

          {/* Co-Inspectors Multi-Selection */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Co-Inspectors Matrix</label>
            <p className="text-[10px] text-slate-400 mb-1">Team Leader is automatically excluded from this pool.</p>
            <div className="max-h-32 overflow-y-auto border border-slate-200 rounded-lg p-2 space-y-1 bg-slate-50">
              {availableInspectors.filter(ins => ins.id !== teamLeader && !traineeInspectors.includes(ins.id)).map(ins => (
                <label key={ins.id} className="flex items-center text-xs space-x-2 p-1 hover:bg-white rounded cursor-pointer justify-between">
                  <div className="flex items-center space-x-2">
                    <input 
                      type="checkbox" 
                      className="rounded text-emerald-600 focus:ring-emerald-500"
                      checked={coInspectors.includes(ins.id)}
                      onChange={() => handleCoInspectorToggle(ins.id)}
                    />
                    <span className="text-slate-700 font-medium">{ins.full_name}</span>
                  </div>
                  <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase rounded bg-slate-200 text-slate-700">
                    {ins.rank || ins.division || 'STAFF'}
                  </span>
                </label>
              ))}
              {availableInspectors.filter(ins => ins.id !== teamLeader && !traineeInspectors.includes(ins.id)).length === 0 && (
                <p className="text-xs text-slate-400 p-1 italic">No extra unallocated staff available.</p>
              )}
            </div>
          </div>

          {/* Trainee Inspectors Checkbox System */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Trainee Inspectors Attachment (Max 2)</label>
            <div className="max-h-32 overflow-y-auto border border-slate-200 rounded-lg p-2 space-y-1 bg-slate-50">
              {availableInspectors.filter(ins => ins.id !== teamLeader && !coInspectors.includes(ins.id)).map(ins => (
                <label key={ins.id} className="flex items-center text-xs space-x-2 p-1 hover:bg-white rounded cursor-pointer justify-between">
                  <div className="flex items-center space-x-2">
                    <input 
                      type="checkbox" 
                      className="rounded text-amber-600 focus:ring-amber-500"
                      checked={traineeInspectors.includes(ins.id)}
                      onChange={() => handleTraineeToggle(ins.id)}
                    />
                    <span className="text-slate-700 font-medium">{ins.full_name}</span>
                  </div>
                  <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase rounded bg-slate-200 text-slate-700">
                    {ins.rank || ins.division || 'STAFF'}
                  </span>
                </label>
              ))}
              {availableInspectors.filter(ins => ins.id !== teamLeader && !coInspectors.includes(ins.id)).length === 0 && (
                <p className="text-xs text-slate-400 p-1 italic">No extra unallocated staff available.</p>
              )}
            </div>
          </div>
        </div>

        {/* Target Foreign Facilities & Product Line Filters */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
          <h3 className="text-sm font-bold uppercase tracking-wider text-slate-800">
            🏭 Target Foreign Facilities & Product Line Filters
          </h3>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Filter by Country</label>
              <select
                value={selectedFacilityCountry}
                onChange={(e) => setSelectedFacilityCountry(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded-lg p-2 bg-white"
              >
                <option value="ALL">All Countries</option>
                {availableCountries.map(country => (
                  <option key={country} value={country}>{country}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Filter by Facility Type</label>
              <select
                value={selectedFacilityDirectorate}
                onChange={(e) => setSelectedFacilityDirectorate(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded-lg p-2 bg-white"
              >
                <option value="ALL">All Types</option>
                <option value="Veterinary">Veterinary Pharmaceuticals</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Sterility Level</label>
              <select
                value={selectedSterility}
                onChange={(e) => setSelectedSterility(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded-lg p-2 bg-white"
              >
                <option value="ALL">All Sterility Levels</option>
                <option value="Sterile">Sterile</option>
                <option value="Non-Sterile">Non-Sterile</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Containment Category</label>
              <select
                value={selectedContainment}
                onChange={(e) => setSelectedContainment(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded-lg p-2 bg-white"
              >
                <option value="ALL">All Categories</option>
                <option value="Standard General Facility">Standard General Facility</option>
                <option value="High Containment">High Containment</option>
                <option value="Beta-Lactams">Beta-Lactams</option>
                <option value="Hormones/Cytotoxics">Hormones/Cytotoxics</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Product Classification</label>
            <select
              value={selectedClassification}
              onChange={(e) => setSelectedClassification(e.target.value)}
              className="w-full text-xs border border-slate-300 rounded-lg p-2 bg-white"
            >
              <option value="ALL">All Product Classifications</option>
              {availableClassifications.map(cls => (
                <option key={cls} value={cls}>{cls}</option>
              ))}
            </select>
          </div>

          <div className="flex gap-2 pt-2">
            <select
              value={selectedFacilityId}
              onChange={(e) => setSelectedFacilityId(e.target.value)}
              className="flex-1 text-xs border border-slate-300 rounded-lg p-2 bg-white"
            >
              <option value="">-- Select Filtered Facility --</option>
              {filteredFacilities.map(f => (
                <option key={f.id} value={f.id}>{f.name} ({f.country})</option>
              ))}
            </select>
            <button
              type="button"
              disabled={!selectedFacilityId}
              onClick={handleAssignFacility}
              className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer"
            >
              Add
            </button>
          </div>

          {/* Travel Logistics Intelligence Card for Active Facility */}
          {activeFacility && (
            <div className="p-3 bg-blue-50 border border-blue-100 rounded-lg space-y-1 text-xs">
              <p className="font-bold text-blue-900 uppercase tracking-wide text-[10px]">✈️ Mission Logistics & Travel Advisory</p>
              <p className="text-slate-700"><strong>Distance from HQ (Abuja):</strong> approx. {activeTravelInfo.dist.toLocaleString()} km</p>
              <p className="text-slate-700"><strong>Recommended Mode:</strong> {activeTravelInfo.mode}</p>
              <p className="text-[10px] text-slate-500 italic">{activeTravelInfo.transitNote} (Est. transit: ~{activeTravelInfo.estimatedHours} hrs)</p>
            </div>
          )}

          <div className="space-y-2 pt-2 border-t border-slate-100">
            <p className="text-xs font-bold text-slate-700">Batch Inspection Itinerary:</p>
            {assignedFacilities.length === 0 ? (
              <p className="text-xs text-slate-400 italic">No facilities added to batch itinerary.</p>
            ) : (
              assignedFacilities.map(fac => (
                <div key={fac.id} className="flex justify-between items-center bg-emerald-50 p-2 rounded border border-emerald-200 text-xs">
                  <div>
                    <span className="font-bold text-emerald-900">{fac.name}</span>
                    <div className="text-[10px] text-slate-600">{fac.address}, {fac.country}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeassignFacility(fac.id)}
                    className="text-rose-600 hover:text-rose-800 font-bold px-1"
                  >
                    ✕
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Middle/Right Column: Map & Proximity Radar */}
      <div className="lg:col-span-7 bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between">
        <div>
          <h3 className="text-sm font-bold uppercase tracking-wider text-slate-800 mb-3">
            🗺️ Geographic Cluster & Travel Intelligence Radar
          </h3>

          <div className="h-[480px] w-full rounded-lg overflow-hidden border border-slate-300 relative z-0 mb-4">
            {isMounted ? (
              <MapContainer
                key={`${centerLat}-${centerLng}`}
                center={[centerLat, centerLng]}
                zoom={5}
                style={{ height: "100%", width: "100%" }}
                className="w-full h-full"
              >
                <TileLayer
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                />

                {/* Primary Active Target Marker (Green) */}
                {activeFacility && (
                  <Marker position={[centerLat, centerLng]} icon={createColoredIcon("#10b981")}>
                    <Popup>
                      <div className="text-xs space-y-1">
                        <strong>{activeFacility.name}</strong><br />
                        📍 {activeFacility.address} ({activeFacility.country})<br />
                        ✈️ <strong>Distance from HQ:</strong> {activeTravelInfo.dist} km<br />
                        🚗 <strong>Transport:</strong> {activeTravelInfo.mode}<br />
                        <span className="text-emerald-600 font-bold">[Primary Target Facility]</span>
                      </div>
                    </Popup>
                  </Marker>
                )}

                {/* 2 Closest Neighbor Markers (Red / Rose) */}
                {closestTwoFacilities.map(neigh => {
                  const neighDist = neigh.latitude != null && neigh.longitude != null ? calculateDistanceKm(centerLat, centerLng, neigh.latitude, neigh.longitude) : null;
                  return (
                    neigh && neigh.latitude != null && neigh.longitude != null && (
                      <Marker key={neigh.id} position={[neigh.latitude, neigh.longitude]} icon={createColoredIcon("#f43f5e")}>
                        <Popup>
                          <div className="text-xs space-y-1">
                            <strong>{neigh.name}</strong> (Closest Neighbor)<br />
                            📍 {neigh.address} ({neigh.country})<br />
                            📏 <strong>Distance from Primary:</strong> ~{neighDist} km<br />
                            <button
                              type="button"
                              onClick={() => {
                                if (!assignedFacilities.some(f => f?.id === neigh.id)) {
                                  setAssignedFacilities([...assignedFacilities, neigh]);
                                }
                              }}
                              className="mt-1 px-2 py-1 bg-emerald-600 text-white rounded text-[10px] font-bold cursor-pointer"
                            >
                              + Add to Batch
                            </button>
                          </div>
                        </Popup>
                      </Marker>
                    )
                  );
                })}
              </MapContainer>
            ) : (
              <div className="flex items-center justify-center h-full bg-slate-100 text-slate-400 text-xs">
                Loading Geospatial Map Interface...
              </div>
            )}
          </div>
        </div>

        <div className="pt-3 border-t border-slate-200 space-y-4">
          <p className="text-xs text-slate-500">
            💡 <span className="text-emerald-600 font-bold">Green pin</span> = Primary Target & HQ Travel Info. <span className="text-rose-600 font-bold">Red pins</span> = 2 closest clustered facilities.
          </p>
          <button
            type="button"
            disabled={!inspectionDate || !teamLeader || assignedFacilities.length === 0 || submitting}
            onClick={handleSubmitSchedule}
            className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-bold rounded-lg shadow-sm transition-all cursor-pointer"
          >
            {submitting ? 'Committing Multi-Table Transactions...' : '🚀 Finalize & Dispatch Mission Orders'}
          </button>
        </div>
      </div>

      {/* Far Right Column: QMS Workforce Audit Sidebar */}
      <div className="w-full lg:w-80 bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col justify-between shadow-sm">
        <div>
          <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-3 border-b border-slate-200 pb-2">
            Workforce Allocation Registry
          </h3>
          <p className="text-[11px] text-slate-500 mb-4 leading-relaxed">
            Select any inspector across the complete workforce pool to audit their outstanding active reports.
          </p>

          <div className="space-y-1 max-h-60 overflow-y-auto pr-1 mb-4">
            {normalizedInspectors.map(ins => (
              <button
                key={ins.id}
                onClick={() => setFocusedInspector(ins)}
                className={`w-full text-left text-xs p-2 rounded flex items-center justify-between border transition-all cursor-pointer ${
                  focusedInspector?.id === ins.id 
                    ? 'bg-slate-800 border-slate-800 text-white font-medium shadow-sm' 
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className="truncate max-w-[130px]">
                  {ins.full_name} <span className="opacity-75 text-[10px]">({ins.rank || ins.division?.toUpperCase() || 'STAFF'})</span>
                </span>
                <span className={`px-1.5 py-0.5 text-[10px] rounded font-bold ${
                  ins.is_available 
                    ? 'bg-emerald-100 text-emerald-800' 
                    : 'bg-amber-100 text-amber-800'
                }`}>
                  {ins.is_available ? 'Ready' : 'Locked'}
                </span>
              </button>
            ))}
          </div>

          {focusedInspector ? (
            <div className="bg-white border border-slate-200 rounded p-3 shadow-inner min-h-[140px]">
              <h4 className="text-xs font-bold text-slate-800 truncate mb-2">
                {focusedInspector.full_name} <span className="text-[10px] text-slate-400">({focusedInspector.rank || focusedInspector.division?.toUpperCase() || 'STAFF'})</span>
              </h4>
              
              {!focusedInspector.is_available && focusedInspector.locked_workflows && focusedInspector.locked_workflows.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-[10px] text-red-600 font-medium">
                    Locked through active mission assignments:
                  </p>
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {focusedInspector.locked_workflows.map((wf, idx) => (
                      <div key={idx} className="border-l-2 border-amber-500 pl-2 py-0.5 bg-slate-50 rounded-r">
                        <p className="text-[11px] font-semibold text-slate-700 truncate">{wf.company_name}</p>
                        <p className="text-[9px] text-slate-500">File ID: #{wf.application_id}</p>
                        <p className="text-[10px] text-amber-700 italic font-medium">{wf.current_step_title}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center pt-4 text-center">
                  <div className="w-2 h-2 rounded-full bg-emerald-500 animate-ping mb-2"></div>
                  <p className="text-[11px] text-slate-500 font-medium">Compliance Check Passed</p>
                  <p className="text-[10px] text-slate-400 mt-0.5 px-2">This staff member has no outstanding pending field logs or unsubmitted reviews.</p>
                </div>
              )}
            </div>
          ) : (
            <div className="border border-dashed border-slate-300 rounded p-4 text-center text-xs text-slate-400 italic bg-white/50 min-h-[140px] flex items-center justify-center">
              No staff selected for workflow verification.
            </div>
          )}
        </div>

        <div className="mt-4 pt-3 border-t border-slate-200 text-[10px] text-slate-400 font-medium bg-slate-100/50 -mx-4 -mb-4 p-4 rounded-b-lg">
          QMS Guardrail Enforcement Point: Divisional Deputy Director Review
        </div>
      </div>

    </div>
  );
}