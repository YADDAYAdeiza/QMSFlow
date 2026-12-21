//`src/app/api/LocalInspectionReports/export-pdf/route.ts`


import { NextRequest, NextResponse } from "next/server";
import puppeteer from "puppeteer-core";
import chromium from "@sparticuz/chromium";
import fs from "fs";
import path from "path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WINDOWS_CHROME_PATHS = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
];

function getLocalExecutablePath(): string {
  for (const candidatePath of WINDOWS_CHROME_PATHS) {
    if (fs.existsSync(candidatePath)) {
      return candidatePath;
    }
  }
  throw new Error(
    "No local Chrome or Edge browser found. Please install Google Chrome or Microsoft Edge."
  );
}

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".svg") return "image/svg+xml";
  return "image/png";
}

function inlinePublicImagesInHtml(html: string): string {
  const publicDir = path.join(process.cwd(), "public");
  const cache = new Map<string, string>();

  return html.replace(
    /(<img\b[^>]*?\bsrc=["'])(\/(?!\/)[^"']+)(["'][^>]*>)/gi,
    (match, prefix: string, relPath: string, suffix: string) => {
      try {
        const cleanPath = relPath.split("?")[0].replace(/^\/+/, "");
        const fullPath = path.resolve(publicDir, cleanPath);

        if (!fullPath.startsWith(path.resolve(publicDir) + path.sep)) {
          return match;
        }

        if (!cache.has(fullPath)) {
          if (!fs.existsSync(fullPath)) {
            return match;
          }
          const mime = getMimeType(fullPath);
          const base64 = fs.readFileSync(fullPath).toString("base64");
          cache.set(fullPath, `data:${mime};base64,${base64}`);
        }

        return `${prefix}${cache.get(fullPath)}${suffix}`;
      } catch {
        return match;
      }
    }
  );
}

export async function POST(req: NextRequest) {
  let browser: Awaited<ReturnType<typeof puppeteer.launch>> | null = null;

  try {
    const { reportHtml, docNumber, source } = await req.json();

    if (!reportHtml) {
      return NextResponse.json(
        { error: "Missing reportHtml payload." },
        { status: 400 }
      );
    }

    if (source) {
      console.log(`[PDF Export] Rendering source=${source} for doc=${docNumber || "N/A"}`);
    }

    const htmlWithInlinedImages = inlinePublicImagesInHtml(String(reportHtml));

    const isProduction = process.env.NODE_ENV === "production";
    const executablePath = isProduction
      ? await chromium.executablePath()
      : getLocalExecutablePath();

    browser = await puppeteer.launch({
      args: isProduction
        ? chromium.args
        : ["--no-sandbox", "--disable-setuid-sandbox"],
      defaultViewport: isProduction ? chromium.defaultViewport : null,
      executablePath,
      headless: isProduction ? chromium.headless : true,
    });

    const page = await browser.newPage();

    const fullDocumentHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <script src="https://cdn.tailwindcss.com"></script>
          <style>
            @page {
              size: A4;
              margin: 15mm;
            }
            body {
              font-family: Arial, sans-serif;
              color: #1e293b;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            .page-break-inside-avoid {
              break-inside: avoid;
              page-break-inside: avoid;
            }
          </style>
        </head>
        <body class="p-4 bg-white">
          ${htmlWithInlinedImages}
        </body>
      </html>
    `;

    await page.setContent(fullDocumentHtml, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await page.evaluate(async () => {
      await Promise.all(
        Array.from(document.images).map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise((resolve) => {
                img.addEventListener("load", resolve, { once: true });
                img.addEventListener("error", resolve, { once: true });
              })
        )
      );
    });

    const pdfBuffer = await page.pdf({
      format: "A4",
      printBackground: true,
      margin: { top: "15mm", bottom: "15mm", left: "15mm", right: "15mm" },
    });

    const safeFileName = String(docNumber || "GMP_Inspection_Report").replace(
      /[^a-zA-Z0-9_-]/g,
      "_"
    );

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${safeFileName}.pdf"`,
      },
    });
  } catch (err: any) {
    console.error("PDF Export Handler Error:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to render PDF binary." },
      { status: 500 }
    );
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}