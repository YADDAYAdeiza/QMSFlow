// @/components/LocalInspectionReports/DG/DGScheduleAnalyticsPanel.tsx
"use client";

import React from "react";
import { Users, Globe, Award, Building2 } from "lucide-react";

export interface RankDistributionItem {
  rank: string;
  count: number;
}

export interface CountryDistributionItem {
  country: string;
  facilityCount: number;
}

interface DGScheduleAnalyticsPanelProps {
  totalFacilities: number;
  uniqueNominatedOfficers: number;
  totalAssignmentSlots: number;
  rankDistribution: RankDistributionItem[];
  countryDistribution: CountryDistributionItem[];
}

export default function DGScheduleAnalyticsPanel({
  totalFacilities,
  uniqueNominatedOfficers,
  totalAssignmentSlots,
  rankDistribution,
  countryDistribution,
}: DGScheduleAnalyticsPanelProps) {
  const maxRankCount = Math.max(1, ...rankDistribution.map((r) => r.count));
  const maxCountryCount = Math.max(
    1,
    ...countryDistribution.map((c) => c.facilityCount)
  );

  // Compact headline summary like "4 DDs, 6 ADs, 20 ACROs"
  const rankSummaryText =
    rankDistribution.length > 0
      ? rankDistribution
          .slice(0, 4)
          .map((item) => {
            const plural =
              item.count === 1 || item.rank.endsWith("s") ? item.rank : `${item.rank}s`;
            return `${item.count} ${plural}`;
          })
          .join(", ")
      : "No officers assigned yet";

  // Compact country summary like "4 in China, 2 in India, 1 in Australia"
  const countrySummaryText =
    countryDistribution.length > 0
      ? countryDistribution
          .slice(0, 4)
          .map((item) => `${item.facilityCount} in ${item.country}`)
          .join(", ")
      : "No foreign countries recorded";

  return (
    <section className="max-w-5xl mx-auto mb-6 space-y-4 print:hidden">
      {/* Top Glanceable KPI Strip */}
      <div className="bg-slate-900 text-white rounded-xl p-5 shadow-md border border-slate-800">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 pb-4 border-b border-slate-800">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-300">
              Director General Executive Briefing Snapshot
            </p>
            <h2 className="text-lg font-bold text-white mt-0.5">
              Schedule Composition &amp; Foreign GMP Footprint
            </h2>
          </div>
          <div className="text-xs text-slate-300 font-mono">
            {totalFacilities} {totalFacilities === 1 ? "Facility" : "Facilities"} •{" "}
            {uniqueNominatedOfficers}{" "}
            {uniqueNominatedOfficers === 1 ? "Nominated Officer" : "Nominated Officers"}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4">
          <div className="bg-slate-800/80 border border-slate-700/80 rounded-lg p-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-indigo-300 mb-1">
              <Award className="w-4 h-4 text-indigo-400" />
              <span>At-a-Glance Staff Rank Mix</span>
            </div>
            <p className="text-sm font-bold text-white">{rankSummaryText}</p>
            <p className="text-[11px] text-slate-400 mt-1">
              {uniqueNominatedOfficers} unique officers across {totalAssignmentSlots} team
              role slots
            </p>
          </div>

          <div className="bg-slate-800/80 border border-slate-700/80 rounded-lg p-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300 mb-1">
              <Globe className="w-4 h-4 text-emerald-400" />
              <span>At-a-Glance Country Breakdown</span>
            </div>
            <p className="text-sm font-bold text-white">{countrySummaryText}</p>
            <p className="text-[11px] text-slate-400 mt-1">
              {countryDistribution.length}{" "}
              {countryDistribution.length === 1 ? "country" : "countries"} represented
            </p>
          </div>
        </div>
      </div>

      {/* Two-Column Distribution & Bar Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. Rank of Nominated Officers */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-lg bg-indigo-50 text-indigo-700">
                <Users className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Nominated Officers by Rank
                </h3>
                <p className="text-xs text-slate-500">
                  Unique staff count per cadre/rank in this batch
                </p>
              </div>
            </div>
            <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
              {uniqueNominatedOfficers} Staff
            </span>
          </div>

          {rankDistribution.length === 0 ? (
            <p className="text-xs text-slate-400 italic py-6 text-center">
              No nominated officers found for this batch.
            </p>
          ) : (
            <div className="space-y-3">
              {rankDistribution.map((item) => {
                const widthPercent = Math.max(
                  8,
                  Math.round((item.count / maxRankCount) * 100)
                );
                return (
                  <div key={item.rank} className="space-y-1">
                    <div className="flex justify-between text-xs font-semibold">
                      <span className="text-slate-800">{item.rank}</span>
                      <span className="font-mono text-indigo-700 font-bold">
                        {item.count}
                      </span>
                    </div>
                    <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-indigo-600 rounded-full transition-all duration-300"
                        style={{ width: `${widthPercent}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 2. Bar Chart of Countries for Conduct of Foreign GMP */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-lg bg-emerald-50 text-emerald-700">
                <Building2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Foreign GMP Facilities by Country
                </h3>
                <p className="text-xs text-slate-500">
                  Number of scheduled facilities per country
                </p>
              </div>
            </div>
            <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              {totalFacilities} Facilities
            </span>
          </div>

          {countryDistribution.length === 0 ? (
            <p className="text-xs text-slate-400 italic py-6 text-center">
              No country data available for this batch.
            </p>
          ) : (
            <div className="space-y-3">
              {countryDistribution.map((item) => {
                const widthPercent = Math.max(
                  8,
                  Math.round((item.facilityCount / maxCountryCount) * 100)
                );
                return (
                  <div key={item.country} className="space-y-1">
                    <div className="flex justify-between text-xs font-semibold">
                      <span className="text-slate-800">{item.country}</span>
                      <span className="font-mono text-emerald-700 font-bold">
                        {item.facilityCount}{" "}
                        {item.facilityCount === 1 ? "facility" : "facilities"}
                      </span>
                    </div>
                    <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-600 rounded-full transition-all duration-300"
                        style={{ width: `${widthPercent}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}