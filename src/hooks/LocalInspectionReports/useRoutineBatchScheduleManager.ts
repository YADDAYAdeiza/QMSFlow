"use client";

import { useState, useCallback, useEffect } from "react";
import type {
  RoutineCandidateFacility,
  RoutineBatchUpdateItem,
} from "@/lib/LocalInspectionReports/services/routineInspectionBatchService";
import type { InitialRoutineBatchPayload } from "@/app/LocalInspectionReports/routine-schedule/page";

export interface RoutineEditableRow {
  rowKey: string;
  scheduleId?: string | null;
  facilityId: string;
  facilityName: string;
  companyName: string;
  facilityAddress: string;
  riskRating: string | null;
  nextInspectionDate: string | null;
  scheduledDate: string;
  inspectionType: string;
  driver: string;
  teamLeaderId: string;
  coInspectorIds: string[];
  traineeIds: string[];
}

export interface InspectorOption {
  id: string;
  name: string;
  role?: string;
  division?: string;
}

interface UseRoutineBatchScheduleManagerOptions {
  initialBatch?: InitialRoutineBatchPayload;
  initialBatchId?: string;
  initialStartDate?: string;
  initialEndDate?: string;
  onSaved?: (result: {
    batchId: string;
    scheduledCount: number;
    scheduleIds: string[];
    startDate: string;
    endDate: string;
  }) => void;
}

export function useRoutineBatchScheduleManager(
  options: UseRoutineBatchScheduleManagerOptions = {}
) {
  const todayStr = new Date().toISOString().slice(0, 10);

  const [batchId, setBatchId] = useState<string | undefined>(
    options.initialBatch?.batchId || options.initialBatchId
  );
  const [startDate, setStartDate] = useState<string>(
    options.initialBatch?.startDate || options.initialStartDate || todayStr
  );
  const [endDate, setEndDate] = useState<string>(
    options.initialBatch?.endDate || options.initialEndDate || todayStr
  );
  const [remarks, setRemarks] = useState<string>(
    options.initialBatch?.remarks || ""
  );

  const [candidates, setCandidates] = useState<RoutineCandidateFacility[]>([]);
  const [rows, setRows] = useState<RoutineEditableRow[]>(
    options.initialBatch?.rows || []
  );
  const [isLoadingCandidates, setIsLoadingCandidates] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!options.initialBatch) return;
    setBatchId(options.initialBatch.batchId);
    setStartDate(options.initialBatch.startDate || todayStr);
    setEndDate(options.initialBatch.endDate || todayStr);
    setRemarks(options.initialBatch.remarks || "");
    setRows(options.initialBatch.rows || []);
  }, [options.initialBatch, todayStr]);

  const loadCandidates = useCallback(
    async (params?: {
      startDate?: string;
      endDate?: string;
      excludeAlreadyScheduled?: boolean;
      riskRatings?: string[];
    }) => {
      setIsLoadingCandidates(true);
      setErrorMessage(null);
      try {
        const query = new URLSearchParams();
        if (params?.startDate) query.set("startDate", params.startDate);
        if (params?.endDate) query.set("endDate", params.endDate);
        if (params?.excludeAlreadyScheduled) {
          query.set("excludeAlreadyScheduled", "true");
        }
        if (params?.riskRatings && params.riskRatings.length > 0) {
          query.set("riskRatings", params.riskRatings.join(","));
        }

        const qs = query.toString();
        const res = await fetch(
          `/api/LocalInspectionReports/routine-schedule/candidates${
            qs ? `?${qs}` : ""
          }`,
          { cache: "no-store" }
        );
        const data = await res.json();

        if (!res.ok || !data.success) {
          throw new Error(
            data.error || "Failed to load routine inspection candidates."
          );
        }

        setCandidates(data.candidates || []);
        return (data.candidates || []) as RoutineCandidateFacility[];
      } catch (err: any) {
        const msg = err?.message || "Error loading candidates.";
        setErrorMessage(msg);
        return [];
      } finally {
        setIsLoadingCandidates(false);
      }
    },
    []
  );

  const addCandidateToBatch = useCallback(
    (candidate: RoutineCandidateFacility, defaultDate?: string) => {
      setSuccessMessage(null);
      setErrorMessage(null);

      setRows((prev) => {
        if (prev.some((r) => r.facilityId === candidate.facilityId)) {
          return prev;
        }

        const chosenDate =
          defaultDate ||
          candidate.existingScheduledDate ||
          candidate.nextInspectionDate ||
          startDate ||
          new Date().toISOString().slice(0, 10);

        const newRow: RoutineEditableRow = {
          rowKey: `${candidate.facilityId}-${Date.now()}`,
          scheduleId: candidate.existingScheduleId || null,
          facilityId: candidate.facilityId,
          facilityName: candidate.facilityName,
          companyName: candidate.companyName,
          facilityAddress: candidate.facilityAddress,
          riskRating: candidate.riskRating,
          nextInspectionDate: candidate.nextInspectionDate,
          scheduledDate: chosenDate,
          inspectionType: "Routine GMP Inspection",
          driver: "",
          teamLeaderId: "",
          coInspectorIds: [],
          traineeIds: [],
        };

        return [...prev, newRow];
      });
    },
    [startDate]
  );

  const removeRowFromBatch = useCallback((rowKey: string) => {
    setSuccessMessage(null);
    setRows((prev) => prev.filter((r) => r.rowKey !== rowKey));
  }, []);

  const updateRowField = useCallback(
    <K extends keyof RoutineEditableRow>(
      rowKey: string,
      field: K,
      value: RoutineEditableRow[K]
    ) => {
      setSuccessMessage(null);
      setRows((prev) =>
        prev.map((r) => (r.rowKey === rowKey ? { ...r, [field]: value } : r))
      );
    },
    []
  );

  const toggleSecondaryInspector = useCallback(
    (
      rowKey: string,
      field: "coInspectorIds" | "traineeIds",
      inspectorId: string
    ) => {
      setSuccessMessage(null);
      setRows((prev) =>
        prev.map((r) => {
          if (r.rowKey !== rowKey) return r;
          const currentList = r[field] || [];
          const exists = currentList.includes(inspectorId);
          const nextList = exists
            ? currentList.filter((id) => id !== inspectorId)
            : [...currentList, inspectorId];
          return { ...r, [field]: nextList };
        })
      );
    },
    []
  );

  const saveRoutineBatch = useCallback(async () => {
    setErrorMessage(null);
    setSuccessMessage(null);

    if (rows.length === 0) {
      const msg =
        "Select at least one categorized facility before saving a routine batch.";
      setErrorMessage(msg);
      return { success: false, error: msg };
    }

    for (const row of rows) {
      if (!row.scheduledDate) {
        const msg = `Scheduled date is required for ${row.companyName} (${row.facilityName}).`;
        setErrorMessage(msg);
        return { success: false, error: msg };
      }
      if (!row.teamLeaderId) {
        const msg = `Select a Team Leader for ${row.companyName} (${row.facilityName}).`;
        setErrorMessage(msg);
        return { success: false, error: msg };
      }
    }

    const payloadUpdates: RoutineBatchUpdateItem[] = rows.map((row) => {
      const inspectors: RoutineBatchUpdateItem["inspectors"] = [];

      if (row.teamLeaderId) {
        inspectors.push({ inspectorId: row.teamLeaderId, role: "TEAM_LEADER" });
      }
      for (const coId of row.coInspectorIds) {
        if (coId && coId !== row.teamLeaderId) {
          inspectors.push({ inspectorId: coId, role: "CO_INSPECTOR" });
        }
      }
      for (const trId of row.traineeIds) {
        if (
          trId &&
          trId !== row.teamLeaderId &&
          !row.coInspectorIds.includes(trId)
        ) {
          inspectors.push({ inspectorId: trId, role: "TRAINEE_INSPECTOR" });
        }
      }

      return {
        scheduleId: row.scheduleId || null,
        facilityId: row.facilityId,
        riskRating: row.riskRating,
        scheduledDate: row.scheduledDate,
        nextInspectionDate: row.nextInspectionDate,
        inspectionType: row.inspectionType,
        driver: row.driver,
        status: "SCHEDULED",
        inspectors,
      };
    });

    const sortedDates = rows.map((r) => r.scheduledDate).sort();
    const resolvedStart = startDate || sortedDates[0];
    const resolvedEnd = endDate || sortedDates[sortedDates.length - 1];

    setIsSaving(true);
    try {
      const res = await fetch(
        "/api/LocalInspectionReports/routine-schedule/batch-update",
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            batchId,
            updates: payloadUpdates,
            startDate: resolvedStart,
            endDate: resolvedEnd,
            remarks: remarks.trim() || undefined,
          }),
        }
      );

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to save routine schedule batch.");
      }

      if (data.batchId) {
        setBatchId(data.batchId);
      }
      if (data.startDate) setStartDate(data.startDate);
      if (data.endDate) setEndDate(data.endDate);

      setSuccessMessage(
        `Saved ${data.scheduledCount} routine facility schedule(s) to batch.`
      );
      options.onSaved?.({
        batchId: data.batchId,
        scheduledCount: data.scheduledCount,
        scheduleIds: data.scheduleIds || [],
        startDate: data.startDate,
        endDate: data.endDate,
      });

      return { success: true, data };
    } catch (err: any) {
      const msg = err?.message || "Unexpected error saving routine batch.";
      setErrorMessage(msg);
      return { success: false, error: msg };
    } finally {
      setIsSaving(false);
    }
  }, [rows, startDate, endDate, batchId, remarks, options]);

  return {
    batchId,
    setBatchId,
    startDate,
    setStartDate,
    endDate,
    setEndDate,
    remarks,
    setRemarks,
    candidates,
    rows,
    setRows,
    isLoadingCandidates,
    isSaving,
    errorMessage,
    successMessage,
    loadCandidates,
    addCandidateToBatch,
    removeRowFromBatch,
    updateRowField,
    toggleSecondaryInspector,
    saveRoutineBatch,
  };
}