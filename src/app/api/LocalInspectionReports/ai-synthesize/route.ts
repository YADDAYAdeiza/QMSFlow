export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { formatPicsReferenceIndexForPrompt } from "@/config/gmpReferences";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function generateWithRetryAndFallback(ai: GoogleGenAI, prompt: string) {
  const models = ["gemini-2.5-flash", "gemini-2.5-flash-lite"];
  let lastError: any;

  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await ai.models.generateContent({
          model,
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          config: { responseMimeType: "application/json" },
        });
      } catch (err: any) {
        lastError = err;
        const status = err?.status ?? err?.code;
        const isTransient = status === 503 || status === 429;
        if (!isTransient) throw err;
        if (attempt === 0) await sleep(1200);
      }
    }
  }

  throw lastError;
}

export async function POST(request: Request) {
  try {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return NextResponse.json(
        { success: false, error: "GEMINI_API_KEY is not configured on the server." },
        { status: 500 }
      );
    }

    const ai = new GoogleGenAI({ apiKey });
    const payload = await request.json();
    const picsIndex = formatPicsReferenceIndexForPrompt();

    const prompt = `
You are an expert NAFDAC Divisional Deputy Director (VMD) and AI Regulatory Assistant specializing in pharmaceutical and veterinary GMP compliance under PIC/S PE 009-17 Part I and Nigerian regulatory instruments.

Use this curated PIC/S PE 009-17 Part I reference index as your primary citation anchor:
${picsIndex}

STRICT CITATION RULES:
- For each observation, pick the closest matching PIC/S reference from the index above and write it in "pics_reference".
- If no entry in the index clearly fits the finding, write: "Verify exact clause in PIC/S PE 009-17 Part I" (do NOT invent a clause number).
- Preserve every observation's original "id" and "severity" ("critical" | "major" | "other") unless the input is empty.
- Also map "nafdac_gmp_2021_reference" and "nafdac_cgmp_reg_2021_reference" conservatively; if unsure of the exact section number, cite the document title and topic rather than fabricating a number.

Return ONLY a valid JSON object matching this exact structure:
{
  "pqs_notes": "...",
  "personnel_notes": "...",
  "premises_equipment_notes": "...",
  "qualification_validation_notes": "...",
  "material_management_notes": "...",
  "laboratory_control_notes": "...",
  "vicinity_assessment": "...",
  "observations": [
    {
      "id": "1",
      "severity": "major",
      "system_category": "Premises & Equipment",
      "text": "Formalized audit finding narrative",
      "pics_reference": "PIC/S PE 009-17 Part I, Ch. 3, 3.6–3.11 — Cross-Contamination Prevention & Dedicated Facilities",
      "nafdac_gmp_2021_reference": "...",
      "nafdac_cgmp_reg_2021_reference": "..."
    }
  ]
}

Input Data:
${JSON.stringify(payload, null, 2)}
    `;

    const response = await generateWithRetryAndFallback(ai, prompt);

    let rawText = response.text || "{}";
    rawText = rawText.replace(/```json/g, "").replace(/```/g, "").trim();

    const enhancedFields = JSON.parse(rawText);

    return NextResponse.json({
      success: true,
      enhancedFields,
    });
  } catch (error: any) {
    console.error("AI Synthesis Error:", error);
    const status = error?.status === 503 || error?.status === 429 ? error.status : 500;
    return NextResponse.json(
      { success: false, error: error.message || "Failed to synthesize report data." },
      { status }
    );
  }
}