import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { readFile, mkdir, writeFile } from "fs/promises";
import path from "path";
import { getWeekStart, getWeekEnd } from "@/lib/utils";
import util from "util";
import { exec } from "child_process";
const execAsync = util.promisify(exec);

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  // const session = await getServerSession(authOptions);
  // if (!session)
  //   return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const invoice = await prisma.invoice.findUnique({ where: { id } });
  if (!invoice)
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });

  // Update status to processing
  await prisma.invoice.update({
    where: { id },
    data: { ocrStatus: "processing" },
  });

  try {
    const filePath = path.join(process.cwd(), "public", invoice.filePath);
    let extractedText = "";
    let geminiData: any = null;

    // Ensure file exists on disk (restore from base64 if needed)
    try {
      if (!require('fs').existsSync(filePath) && invoice.fileData) {
        const { mkdir, writeFile } = require('fs/promises');
        await mkdir(path.dirname(filePath), { recursive: true });
        await writeFile(filePath, Buffer.from(invoice.fileData, 'base64'));
      }
    } catch (fsErr) {
      console.warn("Could not ensure local file on disk:", fsErr);
    }

    const apiKey = process.env.GOOGLE_AI_API_KEY || process.env.GEMINI_API_KEY;
    const openaiKey = process.env.OPENAI_API_KEY;
    const useOpenAI = !!openaiKey;
    if (!apiKey && !useOpenAI) {
      await prisma.invoice.update({ where: { id }, data: { ocrStatus: 'error', notes: 'CRASHED: GEMINI_API_KEY is missing from Hostinger environment variables!' } });
      return NextResponse.json({ error: 'API Key missing' }, { status: 500 });
    }
    const isBankStatementPdf = invoice.type === "pos" && (invoice.platform?.includes("Card") || invoice.fileName?.toLowerCase().includes("card") || invoice.fileName?.toLowerCase().includes("bank") || invoice.fileName?.toLowerCase().includes("walkin"));
    const isHungryBirdsPosPdf = (invoice.type === "pos" && invoice.fileType === "pdf" && (invoice.platform === "Hungry Birds POS" || invoice.platform === "Walk-in Cash")) || isBankStatementPdf;
    const isHerbiesPosPdf = invoice.type === "pos" && invoice.fileType === "pdf" && invoice.platform?.includes("Herbies");

    if ((apiKey || useOpenAI) && !isHungryBirdsPosPdf && !isHerbiesPosPdf) {
      try {
        let fileBuffer: Buffer;
        try {
          fileBuffer = await readFile(filePath);
        } catch (readErr) {
          if (invoice.fileData) {
            fileBuffer = Buffer.from(invoice.fileData, 'base64');
            try {
              await mkdir(path.dirname(filePath), { recursive: true });
              await writeFile(filePath, fileBuffer);
            } catch {}
          } else {
            throw readErr;
          }
        }
        const base64Data = fileBuffer.toString("base64");
        const ext = path.extname(filePath).toLowerCase();
        
        let mimeType = "image/jpeg";
        if (invoice.fileType === "pdf") {
          mimeType = "application/pdf";
        } else if (ext === ".png") {
          mimeType = "image/png";
        } else if (ext === ".webp") {
          mimeType = "image/webp";
        }

        
          const isTastyBun = invoice.platform?.includes("Tasty Bun") || false;
          const isOnlineWeb = invoice.platform?.includes("Online Web") || false;
  
          let prompt = "";
if (invoice.type === "supplier") {
  prompt = `You are an invoice data extractor. Analyse this supplier/wholesale invoice and extract the financial data.
  
Return ONLY a valid JSON object with exactly these fields. Use null if a value is missing:
{
  "invoiceDate": "YYYY-MM-DD",
  "totalVat": 0,
  "totalAmount": 0
}

IMPORTANT:
- Extract the FINAL TOTAL AMOUNT of the invoice. This is the most critical field. It is usually at the bottom next to "TOTAL" or "Amount Due" or "Total GBP Incl. VAT" or "Invoice Total".
- Extract the Invoice Date (not the Due Date).
- CRITICAL UK DATE FORMAT: All invoices are British UK businesses. Dates are strictly formatted as DD/MM/YYYY (Day/Month/Year). For example, "04/11/2026" is 4th November 2026 ("2026-11-04"), NEVER 11th April ("2026-04-11"). Always read the first number as DAY and the second number as MONTH.
- If the image is cut off or a value isn't found, output 0 for numbers.
- For missing dates, use null.
- DO NOT use markdown formatting, ONLY return JSON.`;
} else if (invoice.type === "pos") {
  if (isOnlineWeb) {
    prompt = `You are an invoice data extractor. Analyse this "Online Web" order history / statement report and extract the financial data.
Find every order row. In each row, extract the order date ("Place on [Date]") and the total amount ("Total. £[Amount]").
CRITICAL UK DATE ORDERING: Dates are UK British format. E.g. "01 Nov 2026" or "31 Oct 2026".
Group all extracted orders by their respective Sunday week-ending (Sunday 23:59:59).
For each week bucket:
- "weekStart": Monday 00:00:00 (ISO string, e.g. "2026-10-26T00:00:00.000Z")
- "weekEnd": Sunday 23:59:59 (ISO string, e.g. "2026-11-01T23:59:59.999Z")
- "totalOrders": number of orders in that week
- "grossSales": sum of order totals in that week (number rounded to 2 decimal places)

Return ONLY a valid JSON object matching exactly this format:
{
  "isHungryBirdsMultiWeek": true,
  "webWeeklySales": [
    {
      "weekStart": "YYYY-MM-DDT00:00:00.000Z",
      "weekEnd": "YYYY-MM-DDT23:59:59.999Z",
      "totalOrders": 0,
      "grossSales": 0.00
    }
  ],
  "invoiceDate": "YYYY-MM-DDT23:59:59.999Z",
  "grossSales": 0.00,
  "totalOrders": 0
}

IMPORTANT:
- Extract every single order row without skipping.
- "invoiceDate" must be the latest order date found.
- "grossSales" and "totalOrders" at root must be the overall sum of all orders across all weeks.
- Return ONLY clean JSON. No markdown, no markdown blocks, no code blocks.`;
  } else if (isTastyBun) {
    prompt = `You are an invoice data extractor. Analyse this Tasty Bun "Aggregators Sales by Channel" report and extract the financial data.

Return ONLY a valid JSON object with these fields (use null or 0 if not found):
{
  "dateRange": "DD/MM/YYYY - DD/MM/YYYY",
  "andromedaPOS": { "sales": 0, "orders": 0 },
  "androweb": { "sales": 0, "orders": 0 },
  "app": { "sales": 0, "orders": 0 }
}

IMPORTANT:
- "dateRange" must be explicitly extracted from the top right corner.
- Extract ONLY the "Sales" and "Orders" rows for "Andromeda POS", "Androweb", and "APP". 
- IGNORE ALL OTHER CHANNELS (like Uber Eats, Just Eat, Total, etc.).
- All monetary values should be positive numbers.
- Return ONLY the JSON, no markdown, no explanation.`;
  } else {
    prompt = `You are an invoice data extractor. Analyse this POS report image and extract ALL financial data. 
  
  IMPORTANT: You may receive two different types of images:
  Type 1: A Z-Report summary with 'Gross Sales', 'Net Sales', 'Cash', 'Card', etc.
  Type 2: An 'Order history' list showing individual rows with 'Total. £[Amount]' and 'Place on [Date]'.
  
  IF it is Type 2 (Order history list):
  - Ignore any 'Total Orders £XXXX' at the top as it is an all-time total.
  - You MUST manually extract the amount from EVERY SINGLE ROW ('Total. £[Amount]') and SUM them together to get the salesGross.
  - Count the number of rows to get ordersInStore.
  - Find the earliest and latest 'Place on [Date]' to determine the dateTill.
  
  Return ONLY a valid JSON object with these fields (use null or 0 if not found):
  {
    "dateTill": "YYYY-MM-DD",
    "s4dRegister": { "gross": 0, "net": 0 },
    "consumerApp": { "gross": 0, "net": 0 },
    "website": { "gross": 0, "net": 0 },
    "salesGross": 0, // Put the manual SUM of all rows here if it's Type 2!
    "salesNet": 0,
    "ordersDelivery": 0,
    "ordersInStore": 0, // Put the total row count here if it's Type 2!
    "receipts": {
      "cash": 0,
      "pdq": 0,
      "webCard": 0 // Put the manual SUM of all rows here if it's Type 2!
    },
    "expenses": {
      "oneStop": 0,
      "petrol": 0,
      "wages": 0,
      "other": 0
    },
    "isTastyBunAndromeda": false,
    "andromedaPOS": { "sales": 0, "orders": 0 },
    "androweb": { "sales": 0, "orders": 0 }
  }
  
  - All monetary values should be positive numbers.
  - Return ONLY the JSON, no markdown, no explanation.`;
  }
} else {
  prompt = `You are an invoice data extractor. Analyse this Uber Eats / food delivery platform invoice screenshot or PDF statement and extract ALL financial data. 

Return ONLY a valid JSON object with these fields (use null if not found):
{
  "store": string or null,
  "weekStart": "YYYY-MM-DD",
  "weekEnd": "YYYY-MM-DD",
  "totalOrders": number,
  "customers": number,
  "grossSales": number,
  "commission": number,
  "vat": number,
  "otherFees": number,
  "adSpends": number,
  "topRankFee": number,
  "offersOnItems": number,
  "offerRedemptionFee": number,
  "refunds": number,
  "otherPayments": number,
  "netPaid": number
}

IMPORTANT:
- IF IT IS AN UBER EATS INVOICE:
  * Store: Extract the store/brand name shown at the top (e.g. if you see "TASTY BUN", set "store": "Tasty Bun"; if "HERBIES", set "store": "Herbies Pizza").
  * Dates: In the new Uber Eats format (e.g. "Oct 12 – 18, 2026"), extract weekStart as Monday ("YYYY-MM-DD") and weekEnd as Sunday ("YYYY-MM-DD").
  * grossSales: Extract "Gross Sales" or "Earnings" (e.g. £865.39).
  * commission: Extract "Uber Fees" / "Net Marketplace Fee" (e.g. £48.81).
  * netPaid: ALWAYS extract "Total payout" or "Bank payout" (e.g. £366.33). Do not confuse with individual order Net sales.
  * totalOrders: Sum all orders across delivery types (e.g. "Pick up: 1 orders" + "Delivery using your Staff: 14 orders" = 15).
  * Marketing deductions: Extract "Offers on items (incl. tax)" into offersOnItems, "Offer redemption fee (incl. tax)" into offerRedemptionFee, and "Ad spend (incl. tax)" into adSpends.
  * Other payments: Extract "Amendments" or "Net Chargeback Amount" into otherPayments.
  * Refunds: Extract "Adjustments", "Refunds", or "Net order error adjustments" (as positive absolute value) into refunds.
  * VAT / Rounding: Extract "VAT on marketplace fee" or "Net taxes" into vat, and "VAT rounding adjustment" into vatRoundingAdj.
- IF IT IS A JUST EAT INVOICE: Must extract "totalOrders". grossSales = "Total sales" value (usually found lower down), netPaid = "You will receive from Just Eat" value. DO NOT mix these up. You MUST ONLY extract 3 deductions: "commission", "adSpends" (Top Rank / Promoted placement / Sponsored / Ads), and "otherFees". If you see an "Admin Fee", "Delivery fee", or ANY other random deduction, you MUST bundle it into "otherFees". If there is a "Rebate" or credit, you must SUBTRACT it from "otherFees" (so otherFees = total random deductions - rebates). Top Rank and Promoted fees strictly go into "adSpends".
- IF IT IS A DELIVEROO INVOICE: Set the JSON key "totalOrders" to the number of orders. Set "grossSales" to "Total Order Value". Set "netPaid" to "Total payable". For "commission", extract the TOTAL Deliveroo Commission (Net + VAT). Put any Marketer/Ads/Promoted fees into "adSpends". Put Top Rank fees into "topRankFee". Put all other deductions into "otherFees", and any additional payments into "otherPayments".
- CRITICAL MATH RULE: For Just Eat, the system requires that (grossSales - commission - adSpends - vat - cashOrders - otherFees) EXACTLY equals netPaid. You MUST bundle Admin Fee and all other unlisted deductions into "otherFees", and net them against any Rebates (e.g. 50 deduction - 10 rebate = 40 otherFees) to make this equation balance perfectly. For Uber Eats, use the full equation: (grossSales - commission + vatRoundingAdj - adSpends - topRankFee - adminFee - otherFees - offersOnItems - offerRedemptionFee + refunds) = netPaid. For Deliveroo: (grossSales - commission - adSpends - topRankFee - otherFees + otherPayments) EXACTLY equals netPaid. You MUST put the exact remainder of "Additional Fees" into "otherFees" to make this equation perfectly balance.
- Return ONLY the JSON, no markdown, no explanation.`;
}

        let geminiRes: Response | null = null;
        let retries = 0;
        const maxRetries = 5;
        let backoff = 10000; // Start with 10s backoff for 429

        while (retries < maxRetries) {
          if (useOpenAI) {
               geminiRes = await fetch("https://api.openai.com/v1/chat/completions", {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${openaiKey}`
                  },
                  body: JSON.stringify({
                    model: "gpt-4o",
                    messages: [
                      {
                        role: "user",
                        content: [
                          { type: "text", text: prompt },
                          { type: "image_url", image_url: { url: `data:${mimeType};base64,${base64Data}` } }
                        ]
                      }
                    ],
                    max_tokens: 1000,
                    response_format: { type: "json_object" }
                  })
               });
            } else {
              geminiRes = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    contents: [
                      {
                        parts: [
                          { text: prompt },
                          { inline_data: { mime_type: mimeType, data: base64Data } }
                        ]
                      }
                    ]
                  })
                }
              );
            }

            if (geminiRes.status === 429) {
              console.log(`AI Rate Limit (429) hit. Retrying in ${backoff / 1000}s...`);
              await new Promise((resolve) => setTimeout(resolve, backoff));
              retries++;
              backoff *= 1.5;
            } else {
              break;
            }
        }

        if (geminiRes && geminiRes.ok) {
          const geminiJson = await geminiRes.ok ? await geminiRes.json() : null;
          let rawText = "";
            if (useOpenAI) {
               rawText = geminiJson?.choices?.[0]?.message?.content || "";
            } else {
               rawText = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || "";
            }
          const cleaned = rawText
            .replace(/```json\n?/g, "")
            .replace(/```\n?/g, "")
            .trim();
          try {
            const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
            const validJsonStr = jsonMatch ? jsonMatch[0] : cleaned;
            geminiData = JSON.parse(validJsonStr);
            
            if (
              invoice.type === "platform" &&
              geminiData.grossSales === undefined &&
              geminiData.earnings === undefined &&
              geminiData.netPaid === undefined
            ) {
              require('fs').writeFileSync(path.join(process.cwd(), 'public', 'uploads', 'debug_gemini_val.txt'), "GEMINI VALIDATION FAILED. JSON: " + JSON.stringify(geminiData));
              console.error("Gemini returned empty platform data. Forcing fallback.");
              geminiData = null;
            } else {
              extractedText = `[Gemini Vision] ${JSON.stringify(geminiData)}`;
            }
          } catch (e: any) {
            extractedText = rawText;
            require('fs').writeFileSync(path.join(process.cwd(), 'public', 'uploads', 'debug_gemini.txt'), "GEMINI RAW RESPONSE: " + rawText + " | ERROR: " + e.message);
            console.error("Gemini failed to return valid JSON:", rawText);
          }
        } else if (geminiRes) {
          const errorText = await geminiRes.text();
          console.error("Gemini API Error:", geminiRes.status, errorText);
          if (geminiRes.status === 401 || geminiRes.status === 403) {
            await prisma.invoice.update({
               where: { id },
               data: { ocrStatus: 'error', notes: 'CRASHED: Your Gemini API Key is invalid, expired, or has no quota. Please check the GOOGLE_AI_API_KEY in your Hostinger environment variables.' }
            });
            return NextResponse.json({ error: 'Invalid API Key' }, { status: 500 });
          }
        } else {
          console.error("Gemini API Error: No response received");
        }
      } catch (geminiErr: any) {
        console.error(
          "Gemini Vision failed, falling back to local parsing:",
          geminiErr.message,
        );
      }
    }

    // FALLBACKS (If Gemini didn't succeed or API key was missing)
    if (!geminiData) {
      if (invoice.fileType === "pdf") {
        // PDF text extraction using standalone worker to avoid Next.js bundling crashes (bad XRef entry)
        let stdout, stderr;
        try {
          let workerPath = path.join(process.cwd(), 'scripts', 'pdf-worker.js');
          if (!require('fs').existsSync(workerPath)) {
             workerPath = path.join(process.cwd(), '..', '..', 'scripts', 'pdf-worker.js');
          }
          if (!require('fs').existsSync(workerPath)) {
             workerPath = path.join(process.cwd(), '..', 'scripts', 'pdf-worker.js');
          }
          const result = await execAsync(
            `node "${workerPath}" "${filePath}"`,
            { maxBuffer: 10 * 1024 * 1024 }
          );
          stdout = result.stdout;
          stderr = result.stderr;
        } catch (execErr: any) {
          try {
             const pdfParse = require("pdf-parse");
             const fsLib = require("fs");
             const data = await pdfParse(fsLib.readFileSync(filePath));
             stdout = JSON.stringify({ success: true, text: data.text });
          } catch(nativeErr: any) {
             throw new Error("PDF Worker crashed AND native parse failed: " + execErr.message + " | " + nativeErr.message);
          }
        }
        
        try {
          const res = JSON.parse(stdout.trim());
          if (!res.success) throw new Error(res.error);
          extractedText = res.text;
        } catch (parseErr: any) {
          throw new Error("PDF Worker parse failed: " + (stderr || parseErr.message));
        }
      } else { throw new Error("AI failed to read this image. Please ensure it is clear."); }
    }

    // --- BANK STATEMENT MULTI-WEEK PARSER FOR WALK-IN CARD PAYOUTS ---
    if (invoice.type === "pos" && (invoice.platform?.includes("Card") || invoice.fileName?.toLowerCase().includes("card") || invoice.fileName?.toLowerCase().includes("bank") || invoice.fileName?.toLowerCase().includes("walkin"))) {
      if (!extractedText && invoice.fileType === "pdf") {
        try {
          const { stdout } = await execAsync(`node "${path.join(process.cwd(), 'scripts', 'pdf-worker.js')}" "${filePath}"`);
          const res = JSON.parse(stdout.trim());
          if (res.success) extractedText = res.text;
        } catch (e: any) {
          console.error("PDF worker error:", e);
        }
      }

      if (extractedText) {
        const lines = extractedText.split("\n").map(l => l.trim()).filter(Boolean);
        const weeklySums: Record<string, { weekStart: Date, weekEnd: Date, total: number, itemsCount: number }> = {};
        const monthsMap: Record<string, number> = { jan:0, feb:1, mar:2, apr:3, jun:5, jul:6, aug:7, sep:8, oct:9, nov:10, dec:11, january:0, february:1, march:2, april:3, may:4, june:5, july:6, august:7, september:8, october:9, november:10, december:11 };

        for (let i = 0; i < lines.length; i++) {
          if (lines[i].includes("US Bank Europe Dac")) {
            let dateStr = "";
            for (let j = Math.max(0, i - 4); j <= i; j++) {
              const m = lines[j].match(/(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})/);
              if (m) {
                const mIdx = monthsMap[m[2].toLowerCase()];
                if (mIdx !== undefined) {
                  dateStr = `${m[3]}-${String(mIdx + 1).padStart(2, "0")}-${String(m[1]).padStart(2, "0")}`;
                  break;
                }
              }
            }

            let amount = 0;
            for (let k = i; k <= Math.min(lines.length - 1, i + 5); k++) {
              const matchAmt = lines[k].match(/(?:Paid in \(£\)|Fee \(£\):[^\n]*\n)?\s*([\d,]+\.\d{2})/);
              if (matchAmt && parseFloat(matchAmt[1].replace(/,/g, "")) > 0) {
                amount = parseFloat(matchAmt[1].replace(/,/g, ""));
                break;
              }
            }

            if (dateStr && amount > 0) {
              const dt = new Date(dateStr + "T12:00:00Z");
              const ws = getWeekStart(dt);
              const we = getWeekEnd(ws);
              const weekKey = we.toISOString().substring(0, 10);

              if (!weeklySums[weekKey]) {
                weeklySums[weekKey] = { weekStart: ws, weekEnd: we, total: 0, itemsCount: 0 };
              }
              weeklySums[weekKey].total += amount;
              weeklySums[weekKey].itemsCount += 1;
            }
          }
        }

        const weekEntries = Object.values(weeklySums);
        if (weekEntries.length > 0) {
          for (const entry of weekEntries) {
            const existingInv = await prisma.invoice.findFirst({
              where: { clientId: invoice.clientId, platform: "Walk-in Card", invoiceDate: entry.weekEnd }
            });
            let targetInvId = existingInv?.id;
            if (!existingInv) {
              const newInv = await prisma.invoice.create({
                data: {
                  clientId: invoice.clientId,
                  type: "pos",
                  platform: "Walk-in Card",
                  amount: entry.total,
                  invoiceDate: entry.weekEnd,
                  fileName: invoice.fileName,
                  filePath: invoice.filePath,
                  fileType: invoice.fileType,
                  ocrStatus: "done",
                  notes: `Extracted from bank statement: ${invoice.fileName}`
                }
              });
              targetInvId = newInv.id;
            } else {
              await prisma.invoice.update({
                where: { id: existingInv.id },
                data: { amount: entry.total, ocrStatus: "done" }
              });
            }

            const existingSale = await prisma.sale.findFirst({
              where: { clientId: invoice.clientId, platform: "Walk In Card", weekEnd: entry.weekEnd }
            });
            if (!existingSale) {
              await prisma.sale.create({
                data: {
                  clientId: invoice.clientId,
                  platform: "Walk In Card",
                  store: "Hungry Birds",
                  weekStart: entry.weekStart,
                  weekEnd: entry.weekEnd,
                  grossSales: entry.total,
                  netPaid: entry.total,
                  totalOrders: Math.round(entry.total / 20),
                  commission: 0,
                  vat: 0,
                  notes: `Auto-created from bank statement: ${invoice.fileName}`,
                  invoiceId: targetInvId,
                  is2025: false
                }
              });
            } else {
              await prisma.sale.update({
                where: { id: existingSale.id },
                data: { grossSales: entry.total, netPaid: entry.total }
              });
            }
          }

          const latestWeekEnd = weekEntries.reduce((max, curr) => curr.weekEnd > max ? curr.weekEnd : max, weekEntries[0].weekEnd);
          await prisma.invoice.update({
            where: { id },
            data: {
              ocrStatus: "done",
              invoiceDate: latestWeekEnd,
              amount: weekEntries.reduce((a, b) => a + b.total, 0),
              notes: `Parsed ${weekEntries.length} weekly card statement totals from bank statement`
            }
          });
          return NextResponse.json({ success: true, message: `Successfully extracted ${weekEntries.length} weekly card payout statements.` });
        }
      }
    }

    // --- POS PARSING FOR PDF AND IMAGES ---
      if (invoice.type === "pos" && !geminiData) {
      if (invoice.platform?.includes("Hungry Birds") || invoice.platform?.includes("Online Web") || invoice.fileName?.toLowerCase().includes("website") || invoice.fileName?.toLowerCase().includes("web")) {
        const orderRegex = /Total[.:]?\s*£?\s*([\d,]+\.\d{2})[\s\S]{0,80}?Place(?:d)?\s*on\s*(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})(?:[\s\S]{0,40}?(web))?/gi;
        let match;
        let ordersCount = 0;
        const posWeeklyData: Record<string, { weekStart: Date, weekEnd: Date, totalOrders: number, grossSales: number }> = {};
        const webWeeklyData: Record<string, { weekStart: Date, weekEnd: Date, totalOrders: number, grossSales: number }> = {};
        let latestDate: Date | null = null;
        
        while ((match = orderRegex.exec(extractedText)) !== null) {
           const valueStr = match[1].replace(/,/g, '');
           const value = parseFloat(valueStr);
           const dateStr = match[2];
           const isWeb = !!match[3] || invoice.platform?.includes("Online Web") || invoice.fileName?.toLowerCase().includes("web");
           const orderDate = new Date(dateStr);
           if (isNaN(orderDate.getTime()) || isNaN(value)) continue;
           ordersCount++;
           if (!latestDate || orderDate > latestDate) latestDate = orderDate;
           
           const ws = getWeekStart(orderDate);
           const we = getWeekEnd(ws);
           const weekKey = ws.toISOString();
           
           const targetData = isWeb ? webWeeklyData : posWeeklyData;
           if (!targetData[weekKey]) {
             targetData[weekKey] = { weekStart: ws, weekEnd: we, totalOrders: 0, grossSales: 0 };
           }
           targetData[weekKey].totalOrders += 1;
           targetData[weekKey].grossSales = parseFloat((targetData[weekKey].grossSales + value).toFixed(2));
        }
        if (ordersCount > 0) {
           const totalPosGross = parseFloat(Object.values(posWeeklyData).reduce((sum, w) => sum + w.grossSales, 0).toFixed(2));
           const totalWebGross = parseFloat(Object.values(webWeeklyData).reduce((sum, w) => sum + w.grossSales, 0).toFixed(2));
           geminiData = {
             isHungryBirdsMultiWeek: true,
             posWeeklySales: Object.values(posWeeklyData),
             webWeeklySales: Object.values(webWeeklyData),
             invoiceDate: latestDate,
             grossSales: parseFloat((totalPosGross + totalWebGross).toFixed(2)),
             totalOrders: ordersCount
           };
        }
      } else {
      // Use our custom parser for Herbies POS text
      const lines = extractedText
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l);
      geminiData = {
        dateTill: null,
        salesGross: 0,
        salesNet: 0,
        salesVat: 0,
        ordersTotal: 0,
        receipts: { cash: 0, pdq: 0, webCard: 0 },
        expenses: { oneStop: 0, petrol: 0, wages: 0, other: 0 },
      };

      const extractLastDecimal = (lineIdx: number) => {
        if (lineIdx < lines.length) {
          const match = lines[lineIdx].match(/[\d,]+\.\d{2}/g);
          if (match && match.length > 0) return parseFloat(match[match.length - 1].replace(/,/g, ""));
          return parseFloat(lines[lineIdx].replace(/[^\d.-]/g, "")) || 0;
        }
        return 0;
      };

      const extractLastInteger = (lineIdx: number) => {
        if (lineIdx < lines.length) {
          const match = lines[lineIdx].match(/\d+/g);
          if (match && match.length > 0) {
            return parseInt(match[match.length - 1], 10);
          }
        }
        return 0;
      };

      const dateTillMatch = extractedText.match(/Date till:\s*(\d{2}\/\d{2}\/\d{4})/i);
      if (dateTillMatch) {
        geminiData.dateTill = dateTillMatch[1];
      }

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.includes("Order amount") && !line.includes("Average")) {
          // It could be on the same line or next line
          geminiData.ordersTotal = extractLastInteger(i);
          if (geminiData.ordersTotal === 0) geminiData.ordersTotal = extractLastInteger(i + 1);
        }
        if (line === "Total (gross)") {
          geminiData.salesGross = extractLastDecimal(i + 1);
          const parts = lines[i + 1].match(/[\d,]+\.\d{2}/g);
          if (parts && parts.length === 5) {
            geminiData.grossDelivery = parseFloat(parts[0].replace(/,/g, "")) + parseFloat(parts[1].replace(/,/g, ""));
            geminiData.grossInStore = parseFloat(parts[2].replace(/,/g, "")) + parseFloat(parts[3].replace(/,/g, ""));
          }
        }
        if (line === "Total VAT") {
          geminiData.salesVat = extractLastDecimal(i + 1);
          const parts = lines[i + 1].match(/[\d,]+\.\d{2}/g);
          if (parts && parts.length === 5) {
            geminiData.vatDelivery = parseFloat(parts[0].replace(/,/g, "")) + parseFloat(parts[1].replace(/,/g, ""));
            geminiData.vatInStore = parseFloat(parts[2].replace(/,/g, "")) + parseFloat(parts[3].replace(/,/g, ""));
          }
        }
        if (line === "Total net") {
          geminiData.salesNet = extractLastDecimal(i + 1);
          const parts = lines[i + 1].match(/[\d,]+\.\d{2}/g);
          if (parts && parts.length === 5) {
            geminiData.netDelivery = parseFloat(parts[0].replace(/,/g, "")) + parseFloat(parts[1].replace(/,/g, ""));
            geminiData.netInStore = parseFloat(parts[2].replace(/,/g, "")) + parseFloat(parts[3].replace(/,/g, ""));
          }
        }
        if (line === "Average order net") {
          const parts = lines[i + 1].match(/[\d,]+\.\d{2}/g);
          if (parts && parts.length >= 3) {
            let deliveryAvg = parseFloat(parts[0]);
            let inStoreAvg = parseFloat(parts[1]);
            if (parts.length === 5) {
              deliveryAvg = parseFloat(parts[1]);
              inStoreAvg = parseFloat(parts[3]);
            }
            if (deliveryAvg > 0 && geminiData.netDelivery) {
              geminiData.ordersDelivery = Math.round(geminiData.netDelivery / deliveryAvg);
            }
            if (inStoreAvg > 0 && geminiData.netInStore) {
              geminiData.ordersInStore = Math.round(geminiData.netInStore / inStoreAvg);
            }
          }
        }
        if (
          line === "Order amount" &&
          geminiData.ordersTotal === 0
        )
          geminiData.ordersTotal = parseInt(lines[i + 1].replace(/[^\d]/g, "")) || 1;

        if (line.toLowerCase() === "one stop" && i + 1 < lines.length)
          geminiData.expenses.oneStop = parseFloat(
            lines[i + 1].replace(/,/g, ""),
          );
        if (line.toLowerCase() === "petrol money" && i + 1 < lines.length)
          geminiData.expenses.petrol = parseFloat(
            lines[i + 1].replace(/,/g, ""),
          );
        if (line.toLowerCase() === "wages" && i + 1 < lines.length)
          geminiData.expenses.wages = parseFloat(
            lines[i + 1].replace(/,/g, ""),
          );
        if (line.toLowerCase() === "expense" && i + 1 < lines.length)
          geminiData.expenses.other = parseFloat(
            lines[i + 1].replace(/,/g, ""),
          );
      }
      const receiptsMatch = extractedText.match(
        /Receipts[\s\S]+?Total\n[\d,.]+/i,
      );
      if (receiptsMatch) {
        const cashMatch = receiptsMatch[0].match(/Cash\n([\d,.]+)/i);
        if (cashMatch)
          geminiData.receipts.cash = parseFloat(cashMatch[1].replace(/,/g, ""));
        const pdqMatch = receiptsMatch[0].match(/PDQ\n([\d,.]+)/i);
        if (pdqMatch)
          geminiData.receipts.pdq = parseFloat(pdqMatch[1].replace(/,/g, ""));
        const webCardMatch = receiptsMatch[0].match(/WebCard\n([\d,.]+)/i);
        if (webCardMatch)
          geminiData.receipts.webCard = parseFloat(
            webCardMatch[1].replace(/,/g, ""),
          );
      }

      // Convert date string to YYYY-MM-DD
      if (geminiData.dateTill && geminiData.dateTill.includes("/")) {
        const [day, month, year] = geminiData.dateTill.split("/");
        geminiData.dateTill = `${year}-${month}-${day}`;
      }
      }
    }

    // If Gemini returned structured data (or if we need to run regex fallbacks for POS), map it to ocrData
    let ocrData: any = {};
    if (geminiData || (invoice.type === "pos" && extractedText)) {
      geminiData = geminiData || {};
      if (invoice.type === "pos") {
        if (geminiData.isHungryBirdsMultiWeek) {
          ocrData = geminiData;
        } else if (invoice.platform?.includes("Tasty Bun")) {
          // Tasty Bun Andromeda mapping
          let ws = null;
          let we = null;
          if (geminiData.dateRange) {
            const parts = geminiData.dateRange.split(" - ");
            if (parts.length === 2) {
              const [d1, m1, y1] = parts[0].trim().split("/");
              const [d2, m2, y2] = parts[1].trim().split("/");
              if (y1 && m1 && d1) ws = new Date(`${y1}-${m1}-${d1}T00:00:00Z`);
              if (y2 && m2 && d2) we = new Date(`${y2}-${m2}-${d2}T23:59:59Z`);
            }
          }
          
          // Tasty Bun regex fallback
          const extractTastyBun = (name: string) => {
            if (!extractedText) return null;
            const lines = extractedText.split('\n');
            const lineIdx = lines.findIndex(l => l.includes(name));
            if (lineIdx === -1) return null;
            
            let sales = 0;
            let orders = 0;
            
            const ordersMatch = lines[lineIdx].match(/Orders.*?(\d+)/i);
            if (ordersMatch) orders = parseInt(ordersMatch[1], 10);
            
            if (lineIdx > 0 && lines[lineIdx - 1].toLowerCase().includes('sales')) {
              const salesMatch = lines[lineIdx - 1].match(/Sales.*?£([0-9,.]+)/i);
              if (salesMatch) sales = parseFloat(salesMatch[1].replace(/,/g, ''));
            } else {
              const salesMatch = lines[lineIdx].match(/Sales.*?£([0-9,.]+)/i);
              if (salesMatch) sales = parseFloat(salesMatch[1].replace(/,/g, ''));
            }
            
            if (sales > 0 || orders > 0) {
              return { sales, orders };
            }
            return null;
          };

          const andromedaPOS = geminiData.andromedaPOS?.sales ? geminiData.andromedaPOS : extractTastyBun('Andromeda POS');
          const androweb = geminiData.androweb?.sales ? geminiData.androweb : extractTastyBun('Androweb');
          const app = geminiData.app?.sales ? geminiData.app : extractTastyBun('APP');

          const andromedaSales = andromedaPOS?.sales || 0;
          const androwebSales = androweb?.sales || 0;
          const appSales = app?.sales || 0;
          const totalGross = andromedaSales + androwebSales + appSales;

          ocrData = {
            weekStart: ws,
            weekEnd: we,
            invoiceDate: we,
            grossSales: totalGross,
            isTastyBunAndromeda: true,
            andromedaPOS: andromedaPOS,
            androweb: androweb,
            app: app,
          };
        } else {
          // Regex fallback for S4D channels if Gemini LLM omitted them
          const extractChannel = (name: string) => {
            if (!extractedText) return null;
            const idx = extractedText.indexOf(name);
            if (idx === -1) return null;
            const sub = extractedText.substring(idx, idx + 300);
            const matches = [...sub.matchAll(/£([0-9,.]+)/g)].map(m => parseFloat(m[1].replace(/,/g, '')));
            if (matches.length >= 10) {
              return { net: matches[8], gross: matches[9] };
            }
            return null;
          };

          const s4dRegister = geminiData.s4dRegister?.gross ? geminiData.s4dRegister : extractChannel('S4D Register');
          const consumerApp = geminiData.consumerApp?.gross ? geminiData.consumerApp : extractChannel('ConsumerApp');
          const website = geminiData.website?.gross ? geminiData.website : extractChannel('Website');

          // Herbies mapping
          ocrData = {
            invoiceDate: geminiData.dateTill,
            weekEnd: geminiData.dateTill
              ? new Date(geminiData.dateTill + "T23:59:59Z")
              : null,
            s4dRegister,
            consumerApp,
            website,
            grossSales: geminiData.salesNet ?? 0, // Set to Net Sales per user request
            netPaid: geminiData.salesNet ?? 0,
            vat: geminiData.salesVat ?? 0,
            totalOrders: geminiData.ordersTotal ?? 0,
            receipts: geminiData.receipts,
            posExpenses: geminiData.expenses,
            grossDelivery: geminiData.grossDelivery,
            grossInStore: geminiData.grossInStore,
            vatDelivery: geminiData.vatDelivery,
            vatInStore: geminiData.vatInStore,
            netDelivery: geminiData.netDelivery,
            netInStore: geminiData.netInStore,
            ordersDelivery: geminiData.ordersDelivery,
            ordersInStore: geminiData.ordersInStore,
          };
        }
      } else {
        // Map Gemini's structured output directly to our fields
        const ws = geminiData.weekStart
          ? new Date(geminiData.weekStart + "T00:00:00Z")
          : null;
        const we = geminiData.weekEnd
          ? new Date(geminiData.weekEnd + "T23:59:59Z")
          : null;
        ocrData = {
          store: geminiData.store || null,
          weekStart: ws,
          weekEnd: we,
          invoiceDate: geminiData.invoiceDate || geminiData.weekEnd || null,
          totalAmount: geminiData.totalAmount,
          totalVat: geminiData.totalVat ?? 0,
          items: geminiData.items ?? [],
          totalOrders: geminiData.totalOrders ?? 0,
          customers: geminiData.customers ?? 0,
          grossSales: geminiData.grossSales ?? geminiData.earnings ?? 0,
          commission:
            geminiData.uberFees ??
            geminiData.commission ??
            geminiData.marketplaceFee ??
            0,
          marketing: geminiData.marketing ?? ((geminiData.offersOnItems ?? 0) + (geminiData.offerRedemptionFee ?? 0) + (geminiData.adSpends ?? 0)),
          offersOnItems: geminiData.offersOnItems ?? 0,
          offerRedemptionFee: geminiData.offerRedemptionFee ?? 0,
          adSpends: geminiData.adSpends ?? 0,
          adCredits: geminiData.adCredits ?? 0,
          vatRoundingAdj: geminiData.vatRoundingAdj ?? 0,
          refunds: Math.abs(
            geminiData.netOrderErrorAdjustments ?? geminiData.refunds ?? 0,
          ),
          otherPayments: geminiData.otherPayments ?? geminiData.amendments ?? 0,
          netPaid: geminiData.netPaid ?? geminiData.netSales ?? 0,
          topRankFee: 0,
          cashOrders: 0,
          otherFees: 0,
          adminFee: 0,
          vat: 0,
        };
      }
    } else {
      // Parse extracted text for key financial fields (Tesseract / PDF fallback)
      if (invoice.type === "supplier") {
        ocrData = parseSupplierInvoice(extractedText, invoice.fileName);
      } else if (invoice.platform?.includes("Uber Eats")) {
        ocrData = parseUberEatsInvoice(extractedText);
      } else if (invoice.platform?.includes("Just Eat")) {
        ocrData = parseJustEatInvoice(extractedText);
      } else if (invoice.platform?.includes("Deliveroo")) {
        await prisma.invoice.update({ where: { id }, data: { notes: 'DEBUG_TEXT: ' + extractedText.substring(0, 1500) } });
          ocrData = parseDeliverooInvoice(extractedText);
      } else {
        ocrData = parseInvoiceText(extractedText, invoice.platform);
      }
    }

    const finalAmount =
      ocrData.grossSales || ocrData.totalAmount || ocrData.receipts?.webCard || ocrData.receipts?.pdq || invoice.amount;
    const extractedDate = ocrData.invoiceDate
      ? new Date(ocrData.invoiceDate)
      : invoice.invoiceDate
        ? new Date(invoice.invoiceDate)
        : null;

    if (invoice.type === "supplier") {
      if (!finalAmount || !extractedDate) {
        throw new Error("AI failed to extract Date or Amount. Please enter manually.");
      }
    }

    // 2. Smart AI Data Detection (Cross-referencing)
    if (finalAmount && extractedDate) {
      const dt = new Date(extractedDate);
      if (!isNaN(dt.getTime())) {
        const startOfDay = new Date(dt);
        startOfDay.setHours(0, 0, 0, 0);
        const endOfDay = new Date(dt);
        endOfDay.setHours(23, 59, 59, 999);

        const duplicate = await prisma.invoice.findFirst({
          where: {
            id: { not: id },
            clientId: invoice.clientId,
            type: invoice.type,
            platform: invoice.platform,
            supplierId: invoice.supplierId,
            amount: finalAmount,
            invoiceDate: {
              gte: startOfDay,
              lte: endOfDay,
            },
          },
        });

      if (duplicate) {
        await prisma.invoice.update({
          where: { id },
          data: {
            ocrStatus: "error",
            notes:
              "Duplicate detected by AI: Another invoice with the exact same Date, Supplier, and Amount already exists.",
          },
        });
        return NextResponse.json(
          { error: "Duplicate invoice detected by AI" },
          { status: 409 },
        );
      }
      }
    }

    const parsedInvoiceDate = ocrData.invoiceDate
      ? new Date(ocrData.invoiceDate)
      : ocrData.weekStart
        ? new Date(ocrData.weekStart)
        : undefined;

    let finalInvoiceDate = parsedInvoiceDate;

    // Failsafe: Try to extract date from the filename if AI failed
    if (!finalInvoiceDate && invoice.fileName) {
      const shortMonths = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
      const match = invoice.fileName.match(/(?:(\d{1,2})[_\s]+)?(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*(?:[_\s]+(\d{1,2}))?/i);
      if (match) {
        const monthWord = match[2].toLowerCase();
        let monthIndex = shortMonths.indexOf(monthWord);
        
        let dayStr = match[3];
        if (match[1] && match[3]) {
          dayStr = parseInt(match[3]) <= 31 ? match[3] : match[1];
        } else if (match[1]) {
          dayStr = match[1];
        } else if (match[3]) {
          dayStr = match[3];
        }
        
        if (dayStr) {
          const day = parseInt(dayStr, 10);
          if (monthIndex !== -1 && day >= 1 && day <= 31) {
            finalInvoiceDate = new Date(Date.UTC(2026, monthIndex, day, 12, 0, 0));
            if (!ocrData.invoiceDate) ocrData.invoiceDate = finalInvoiceDate;
            console.log(`[OCR FALLBACK] Extracted date ${finalInvoiceDate.toISOString()} from filename: ${invoice.fileName}`);
          }
        }
      }
    }
    // Safeguard: Check if AI inverted day/month or misread supplier date compared to filename (e.g. "Nov 21" read as Nov 04)
    if (finalInvoiceDate && invoice.fileName) {
      const shortMonths = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
      const fnMonthDayMatch = invoice.fileName.match(/(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[\s_-]+(\d{1,2})(?=[a-z]?(?:[\s_.-]|$))/i);
      const fnMatch = fnMonthDayMatch || invoice.fileName.match(/(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*/i);
      if (fnMatch) {
        const fnMonthIndex = shortMonths.indexOf(fnMatch[1].toLowerCase());
        const extractedMonth = finalInvoiceDate.getUTCMonth();
        const extractedDay = finalInvoiceDate.getUTCDate();

        if (invoice.type === 'supplier' && fnMonthDayMatch) {
          const fnDay = parseInt(fnMonthDayMatch[2], 10);
          if (fnMonthIndex !== -1 && fnDay >= 1 && fnDay <= 31 && (extractedMonth !== fnMonthIndex || extractedDay !== fnDay)) {
            const correctedDate = new Date(Date.UTC(finalInvoiceDate.getUTCFullYear(), fnMonthIndex, fnDay, 12, 0, 0));
            console.log(`[OCR SUPPLIER DATE AUTO-CORRECTION] Corrected ${finalInvoiceDate.toISOString()} to ${correctedDate.toISOString()} based on filename: ${invoice.fileName}`);
            finalInvoiceDate = correctedDate;
            if (ocrData) ocrData.invoiceDate = correctedDate.toISOString().split('T')[0];
          }
        } else if (extractedMonth !== fnMonthIndex && extractedDay === fnMonthIndex + 1 && extractedMonth + 1 <= 31) {
          const flippedDate = new Date(Date.UTC(finalInvoiceDate.getUTCFullYear(), fnMonthIndex, extractedMonth + 1, 12, 0, 0));
          console.log(`[OCR UK DATE AUTO-CORRECTION] Swapped inverted date from ${finalInvoiceDate.toISOString()} to ${flippedDate.toISOString()} based on filename: ${invoice.fileName}`);
          finalInvoiceDate = flippedDate;
          if (ocrData) ocrData.invoiceDate = flippedDate.toISOString().split('T')[0];
        }
      }
    }

    // Force 2025 year if flag is set
    if (invoice.is2025) {
      if (finalInvoiceDate) finalInvoiceDate.setUTCFullYear(2025);
      if (ocrData.weekStart && ocrData.weekStart instanceof Date) ocrData.weekStart.setUTCFullYear(2025);
      if (ocrData.weekEnd && ocrData.weekEnd instanceof Date) ocrData.weekEnd.setUTCFullYear(2025);
      if (ocrData.invoiceDate) {
        const d = new Date(ocrData.invoiceDate);
        d.setUTCFullYear(2025);
        ocrData.invoiceDate = d;
      }
    } else {
      // For live client invoices (2026), correct OCR misreading 2026 as 2020 or < 2024
      if (finalInvoiceDate && finalInvoiceDate.getUTCFullYear() < 2024) {
        finalInvoiceDate.setUTCFullYear(2026);
      }
      if (ocrData.invoiceDate) {
        const d = new Date(ocrData.invoiceDate);
        if (d.getUTCFullYear() < 2024) {
          d.setUTCFullYear(2026);
          ocrData.invoiceDate = d;
        }
      }
    }


    // Update invoice in database
    const debugInfo = geminiData
      ? "SUCCESS"
      : `FAILED. RawText: ${extractedText?.substring(0, 500)}`;
    const updatedInvoice = await prisma.invoice.update({
      where: { id },
      data: {
        ocrStatus: "done",
        ocrData: JSON.stringify({
          ...ocrData,
          rawText: extractedText?.substring(0, 2000) || "",
        }),
        amount: finalAmount,
        invoiceDate: finalInvoiceDate,
        notes: debugInfo,
      },
    });

    // Note: We no longer auto-create 'Expense' records for 'supplier' invoices
    // because Supplier invoices are now tracked directly via the Invoices table
    // and shown distinctly in the Combined Expenses Dashboard.

    // Auto-create Stock Count
    if (invoice.type === "stock" && finalAmount) {
      const stockDate = finalInvoiceDate || new Date();
      // Snap to weekend (Sunday)
      const weekStart = getWeekStart(stockDate);
      const weekEnd = getWeekEnd(weekStart);

      await prisma.stock.create({
        data: {
          clientId: invoice.clientId,
          weekEnd: weekEnd,
          value: finalAmount,
          franchise: invoice.platform || "Combined",
          notes: `Auto-created from stock count upload: ${invoice.fileName}`,
        },
      });
    }

    // Auto-create Sale or Expense linked records
    if (invoice.type === "platform" && invoice.platform) {
      const isValidDate = (d: any) => d && !isNaN(new Date(d).getTime());
      let rawInvoiceDate = ocrData.invoiceDate ? new Date(ocrData.invoiceDate) : (invoice.invoiceDate ? new Date(invoice.invoiceDate) : new Date(invoice.createdAt));
      if (isNaN(rawInvoiceDate.getTime())) rawInvoiceDate = new Date();

      let wsCandidate = isValidDate(ocrData.weekStart) ? new Date(ocrData.weekStart) : null;
      let weCandidate = isValidDate(ocrData.weekEnd) ? new Date(ocrData.weekEnd) : null;

      if (!wsCandidate && weCandidate) wsCandidate = getWeekStart(weCandidate);
      if (!weCandidate && wsCandidate) weCandidate = getWeekEnd(wsCandidate);
      if (!wsCandidate) wsCandidate = getWeekStart(rawInvoiceDate);
      if (!weCandidate) weCandidate = getWeekEnd(wsCandidate);

      const weekStart = wsCandidate;
      const weekEnd = weCandidate;

      let storeName = "Combined";
      if (invoice.platform?.includes("Herbies")) storeName = "Herbies Pizza";
      if (invoice.platform?.includes("Tasty Bun")) storeName = "Tasty Bun";
      if (ocrData.store && (ocrData.store.toLowerCase().includes("tasty") || ocrData.store === "Tasty Bun")) storeName = "Tasty Bun";
      if (ocrData.store && (ocrData.store.toLowerCase().includes("herbie") || ocrData.store === "Herbies Pizza")) storeName = "Herbies Pizza";
      if (invoice.clientId === "client-1") storeName = "Hungry Birds";

      let parsedGross = ocrData.grossSales ?? ocrData.totalAmount ?? finalAmount ?? 0;
      let parsedNet = ocrData.netPaid ?? 0;

      // Fix OCR swapping Net and Gross
      if (parsedNet > parsedGross && parsedGross > 0) {
        const temp = parsedGross;
        parsedGross = parsedNet;
        parsedNet = temp;
      }

      let cleanPlatform = invoice.platform || "Unknown";
      if (cleanPlatform.includes("Herbies Pizza ")) cleanPlatform = cleanPlatform.replace("Herbies Pizza ", "");
      if (cleanPlatform.includes("Tasty Bun ")) cleanPlatform = cleanPlatform.replace("Tasty Bun ", "");
      if (cleanPlatform.includes("Hungry Birds ")) cleanPlatform = cleanPlatform.replace("Hungry Birds ", "");

      try {
        // Create linked Sale record
        await prisma.sale.create({
          data: {
            clientId: invoice.clientId,
            is2025: invoice.is2025,
            platform: cleanPlatform,
            store: storeName,
            weekStart,
            weekEnd,
            totalOrders: ocrData.totalOrders ?? 0,
            customers: ocrData.customers ?? 0,
            grossSales: parsedGross,
            commission: ocrData.commission ?? 0,
            vat: ocrData.vat ?? 0,
            adminFee: ocrData.adminFee ?? 0,
            topRankFee: ocrData.topRankFee ?? 0,
            refunds: ocrData.refunds ?? 0,
            cashOrders: ocrData.cashOrders ?? 0,
            otherFees: ocrData.otherFees ?? 0,
            netPaid: parsedNet,
            // Extended Uber Eats fields
            marketing: ocrData.marketing ?? 0,
            offersOnItems: ocrData.offersOnItems ?? 0,
            offerRedemptionFee: ocrData.offerRedemptionFee ?? 0,
            adSpends: ocrData.adSpends ?? 0,
            adCredits: ocrData.adCredits ?? 0,
            vatRoundingAdj: ocrData.vatRoundingAdj ?? 0,
            otherPayments: ocrData.otherPayments ?? 0,
            notes: `Auto-created from scanned invoice: ${invoice.fileName}`,
            invoiceId: invoice.id,
          },
        });
      } catch (saleErr: any) {
        // Sale creation failed (e.g. schema not updated) - try without extended fields
        try {
          await prisma.sale.create({
            data: {
              clientId: invoice.clientId,
            is2025: invoice.is2025,
              platform: cleanPlatform,
              store: storeName,
              weekStart,
              weekEnd,
              totalOrders: ocrData.totalOrders ?? 0,
              grossSales: parsedGross,
              commission: ocrData.commission ?? 0,
              vat: ocrData.vat ?? 0,
              adminFee: ocrData.adminFee ?? 0,
              topRankFee: ocrData.topRankFee ?? 0,
              refunds: ocrData.refunds ?? 0,
              cashOrders: ocrData.cashOrders ?? 0,
              otherFees: ocrData.otherFees ?? 0,
              netPaid: parsedNet,
              notes: `Auto-created from scanned invoice: ${invoice.fileName}`,
              invoiceId: invoice.id,
            },
          });
        } catch (fallbackErr: any) {
          console.error(
            "Sale create fallback also failed:",
            fallbackErr.message,
          );
          // Update invoice notes with the error but keep status as done
          await prisma.invoice.update({
            where: { id },
            data: {
              notes: `OCR succeeded but sale record creation failed: ${fallbackErr.message}`,
            },
          });
        }
      }
    } else if (invoice.type === "expense" && finalAmount) {
      const expenseDate = ocrData.invoiceDate
        ? new Date(ocrData.invoiceDate)
        : new Date(invoice.invoiceDate || invoice.createdAt);

      // Create linked Expense record
      await prisma.expense.create({
        data: {
          clientId: invoice.clientId,
          category: "misc",
          subcategory: invoice.platform || "Scanned Receipt",
          amount: finalAmount,
          period: "weekly",
          date: expenseDate,
          notes: `Auto-created from scanned receipt: ${invoice.fileName}`,
          invoiceId: invoice.id,
        },
      });
    } else if (invoice.type === "pos" && invoice.platform) {
      const expenseDate = ocrData.invoiceDate
        ? new Date(ocrData.invoiceDate)
        : new Date(invoice.invoiceDate || invoice.createdAt);
      const weekStart = ocrData.weekStart || getWeekStart(expenseDate);
      const weekEnd = ocrData.weekEnd || getWeekEnd(weekStart);
      const storeName = (invoice.clientId === 'client-1' || invoice.platform?.includes('Hungry Birds')) ? 'Hungry Birds' : invoice.platform.replace(" POS", "");

      if (ocrData.isHungryBirdsMultiWeek) {
        // Multi-week sales records from Hungry Birds website POS
        const processWeeklyData = async (weeklyData: any[], platformName: string, commissionRate: number) => {
          for (const weekData of weeklyData) {
            const { weekStart: rawWs, weekEnd: rawWe, totalOrders, grossSales } = weekData;
            if (!grossSales && !totalOrders) continue;
            const ws = new Date(rawWs);
            const we = new Date(rawWe);
            const validGross = typeof grossSales === 'number' && !isNaN(grossSales) ? grossSales : 0;
            const validOrders = typeof totalOrders === 'number' && !isNaN(totalOrders) ? totalOrders : 0;
            const commission = parseFloat((validGross * commissionRate).toFixed(2));
            const netPaid = parseFloat((validGross - commission).toFixed(2));
            
            const endOfWeek = new Date(we);
            const existingSale = await prisma.sale.findFirst({
              where: {
                clientId: invoice.clientId,
                store: storeName,
                platform: platformName,
                weekEnd: {
                  gte: new Date(endOfWeek.getTime() - 24 * 60 * 60 * 1000),
                  lte: new Date(endOfWeek.getTime() + 24 * 60 * 60 * 1000)
                }
              }
            });
            if (existingSale) {
              await prisma.sale.update({
                where: { id: existingSale.id },
                data: {
                  totalOrders: validOrders,
                  grossSales: validGross,
                  commission,
                  netPaid,
                  notes: `Auto-updated from Online Web order history: ${invoice.fileName}`,
                  invoiceId: invoice.id
                }
              });
            } else {
              await prisma.sale.create({
                data: {
                  clientId: invoice.clientId,
                  is2025: invoice.is2025,
                  platform: platformName,
                  store: storeName,
                  weekStart: ws,
                  weekEnd: we,
                  totalOrders: validOrders,
                  grossSales: validGross,
                  netPaid,
                  commission,
                  vat: 0,
                  notes: `Auto-created from multi-week POS upload: ${invoice.fileName}`,
                  invoiceId: invoice.id
                }
              });
            }
          }
        };

        if (ocrData.webWeeklySales?.length > 0) {
          await processWeeklyData(ocrData.webWeeklySales, 'Online Web', 0.0);
        }
        if (ocrData.posWeeklySales?.length > 0) {
          await processWeeklyData(ocrData.posWeeklySales, 'Hungry Birds POS', 0.0);
        }
      } else if (ocrData.isTastyBunAndromeda) {
        // Tasty Bun: Create 3 specific records
        const createTastyBunRecord = async (platformName: string, channelData: any) => {
          if (!channelData || (channelData.sales === 0 && channelData.orders === 0)) return;
          await prisma.sale.create({
            data: {
              clientId: invoice.clientId,
            is2025: invoice.is2025,
              platform: platformName,
              store: storeName,
              weekStart,
              weekEnd,
              totalOrders: channelData.orders || 0,
              grossSales: channelData.sales || 0,
              commission: channelData.sales * 0.04,
              vat: 0,
              netPaid: channelData.sales - (channelData.sales * 0.04),
              notes: `Auto-created from Tasty Bun Andromeda report: ${invoice.fileName}`,
              invoiceId: invoice.id,
            },
          });
        };

        await createTastyBunRecord(`${storeName} POS`, ocrData.andromedaPOS);
        await createTastyBunRecord(`${storeName} Website`, ocrData.androweb);
        await createTastyBunRecord(`${storeName} Mobile App`, ocrData.app);
      } else {
        // Herbies Pizza: Create Sales record for POS
        const hasS4D = ocrData.s4dRegister && (ocrData.s4dRegister.gross > 0 || ocrData.consumerApp?.gross > 0 || ocrData.website?.gross > 0);
        
        if (hasS4D) {
          // S4D Format
          const posNet = ocrData.s4dRegister?.net || 0;
          const posOrders = ocrData.ordersInStore || ocrData.s4dRegister?.orders || 0;
          const posCommission = 0; // 0% commission on S4D POS

          if (posNet > 0 || posOrders > 0) {
            await prisma.sale.create({
              data: {
                clientId: invoice.clientId,
            is2025: invoice.is2025,
                platform: 'Herbies POS',
                store: storeName,
                weekStart,
                weekEnd,
                totalOrders: posOrders,
                grossSales: posNet, // Net Sales!
                commission: posCommission,
                vat: 0,
                netPaid: posNet - posCommission,
                cashOrders: 0,
                otherPayments: 0,
                notes: `Auto-created from S4D Register: ${invoice.fileName}`,
                invoiceId: invoice.id,
              },
            });
          }

          const webNet = (ocrData.consumerApp?.net || 0) + (ocrData.website?.net || 0);
          const webOrders = ocrData.ordersDelivery || (ocrData.consumerApp?.orders || 0) + (ocrData.website?.orders || 0);
          const webCommission = webNet * 0.085; // 8.5% total commission
          const webOtherFees = 0; // Removing the 3.5% bank fee per user request

          if (webNet > 0 || webOrders > 0) {
            await prisma.sale.create({
              data: {
                clientId: invoice.clientId,
            is2025: invoice.is2025,
                platform: 'Herbies Web & App',
                store: storeName,
                weekStart,
                weekEnd,
                totalOrders: webOrders,
                grossSales: webNet, // Net Sales!
                commission: webCommission,
                otherFees: webOtherFees,
                vat: 0,
                netPaid: webNet - webCommission - webOtherFees,
                notes: `Auto-created from S4D ConsumerApp & Website: ${invoice.fileName}`,
                invoiceId: invoice.id,
              },
            });
          }
        } else if (ocrData.grossSales !== undefined || ocrData.totalOrders !== undefined) {
          // Fallback to old Herbies POS format
          const ordersWebsite = ocrData.ordersDelivery ?? 0;
          const websiteGross = ocrData.receipts?.webCard ?? 0;
          const websiteVat = websiteGross / 6; // Approximating 20% VAT
          const websiteNet = websiteGross - websiteVat;
          const websiteCommission = websiteNet * 0.085; // 8.5% commission (taken from net sales)
          const websiteOtherFees = 0; // Removing the 3.5% bank fee per user request

          const ordersPOS = ocrData.ordersInStore ?? ((ocrData.totalOrders ?? 0) - ordersWebsite);
          const posGross = Math.max(0, (ocrData.grossSales ?? 0) - websiteGross);
          const posVat = Math.max(0, (ocrData.vat ?? 0) - websiteVat);
          const posNet = Math.max(0, (ocrData.netPaid ?? 0) - websiteNet);
          const posCommission = 0; // 0% commission from net sales

          await prisma.sale.create({
            data: {
              clientId: invoice.clientId,
            is2025: invoice.is2025,
              platform: invoice.platform,
              store: storeName,
              weekStart,
              weekEnd,
              totalOrders: ordersPOS,
              grossSales: posGross,
              commission: posCommission,
              vat: posVat,
              netPaid: posGross - posCommission,
              cashOrders: 0,
              otherPayments: 0,
              notes: `Auto-created from POS report: ${invoice.fileName}`,
              invoiceId: invoice.id,
            },
          });

          // Create Sales record for Herbies Website
          if (websiteGross > 0 || ordersWebsite > 0) {
            await prisma.sale.create({
              data: {
                clientId: invoice.clientId,
            is2025: invoice.is2025,
                platform: storeName === 'POS Sales' || storeName === 'Online Web' ? 'Online Web' : `${storeName} Website`,
                store: storeName,
                weekStart,
                weekEnd,
                totalOrders: ordersWebsite,
                grossSales: websiteGross,
                commission: websiteCommission,
                otherFees: websiteOtherFees,
                vat: websiteVat,
                netPaid: websiteGross - websiteCommission - websiteOtherFees,
                notes: `Auto-created from POS report WebCard/Delivery Orders: ${invoice.fileName}`,
                invoiceId: invoice.id,
              },
            });
          }
        }
      }

      // Distribute POS expenses if they exist
      if (ocrData.posExpenses) {
        const pExp = ocrData.posExpenses;

        // One Stop (Supplier Invoice)
        if (pExp.oneStop > 0) {
          // Find or create 'One Stop' supplier
          let oneStopSup = await prisma.supplier.findFirst({
            where: { name: "One Stop", clientId: invoice.clientId },
          });
          if (!oneStopSup) {
            oneStopSup = await prisma.supplier.create({
              data: {
                clientId: invoice.clientId,
                name: "One Stop",
                category: "food",
                franchise: "Combined",
              },
            });
          }
          await prisma.invoice.create({
            data: {
              clientId: invoice.clientId,
            is2025: invoice.is2025,
              type: "supplier",
              supplierId: oneStopSup.id,
              platform: storeName,
              amount: pExp.oneStop,
              invoiceDate: expenseDate,
              fileName: `Extracted from POS: ${invoice.fileName}`,
              filePath: invoice.filePath,
              fileType: invoice.fileType,
              ocrStatus: "done",
              notes: "Auto-created from POS report",
              sourceInvoiceId: invoice.id,
            },
          });
        }

        // Drivers Petrol (Expense -> 'fuel' category)
        if (pExp.petrol > 0) {
          await prisma.expense.create({
            data: {
              clientId: invoice.clientId,
            is2025: invoice.is2025,
              category: "fuel",
              subcategory: "Drivers Petrol",
              amount: pExp.petrol,
              period: "weekly",
              date: expenseDate,
              notes: `Auto-created from POS report: ${invoice.fileName}`,
              invoiceId: invoice.id,
            },
          });
        }

        // Other Expense
        if (pExp.other > 0) {
          await prisma.expense.create({
            data: {
              clientId: invoice.clientId,
            is2025: invoice.is2025,
              category: "misc",
              subcategory: "Other POS Expense",
              amount: pExp.other,
              period: "weekly",
              date: expenseDate,
              notes: `Auto-created from POS report: ${invoice.fileName}`,
              invoiceId: invoice.id,
            },
          });
        }
      }
    }

    return NextResponse.json({ success: true, data: ocrData });
  } catch (err: any) {
    console.error("OCR ROUTE CRASHED:", err.stack);
    await prisma.invoice.update({
      where: { id },
      data: { ocrStatus: "error", notes: `CRASHED: ${err.message}` },
    });
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

function parseSupplierInvoice(text: string, fileName: string = '') {
  const result: any = {};

  // --- DATE PARSING ---
  // Priority 1: "Invoice Date" label followed by DD/MM/YYYY (Herbies style)
  const invoiceDateSlash = text.match(
    /Invoice\s*Date[\s\S]{0,60}?(\d{1,2}\/\d{1,2}\/\d{4})/i,
  );
  // Priority 2: "Delivery Date: 06/05/2026" (Express Foodservice style)
  const deliveryDateSlash = text.match(
    /Delivery\s*Date[\s:]+(\d{1,2}\/\d{1,2}\/\d{4})/i,
  );
  // Priority 3: "Posting Date\n6. May 2026" or "6 May 2026" (word date format)
  const postingDateWord = text.match(
    /(?:Posting|Invoice)\s*Date[\s\S]{0,30}?(\d{1,2})[.\s]+([A-Za-z]+)\s+(\d{4})/i,
  );
  // Priority 4: Simple "Date    08/05/2026" (JJ Foodservice receipt style)
  const simpleDateField = text.match(/^Date\s+(\d{1,2}\/\d{1,2}\/\d{4})/im);
  // Priority 5: JJ Food Service standalone date & time
  const jjDateField = text.match(/(\d{1,2}\/\d{1,2}\/\d{4})\s+\d{2}:\d{2}:\d{2}/);

  const parseSlashDDMMYYYY = (str: string) => {
    const parts = str.split("/");
    let year = parseInt(parts[2]);
    // Fix OCR misreading: 2026 → 2006, 2026 → 2016 etc. Any year before 2020 is wrong
    if (year < 2020) year = year + 20;
    if (year < 2020) year = 2026; // final fallback
    return `${year}-${parts[1].padStart(2, "0")}-${parts[0].padStart(2, "0")}`;
  };

  const monthMap: Record<string, string> = {
    january: "01",
    february: "02",
    march: "03",
    april: "04",
    may: "05",
    june: "06",
    july: "07",
    august: "08",
    september: "09",
    october: "10",
    november: "11",
    december: "12",
  };

  if (invoiceDateSlash) {
    result.invoiceDate = parseSlashDDMMYYYY(invoiceDateSlash[1]);
  } else if (deliveryDateSlash) {
    result.invoiceDate = parseSlashDDMMYYYY(deliveryDateSlash[1]);
  } else if (postingDateWord) {
    const mon = monthMap[postingDateWord[2].toLowerCase()];
    if (mon)
      result.invoiceDate = `${postingDateWord[3]}-${mon}-${postingDateWord[1].padStart(2, "0")}`;
  } else if (jjDateField) {
    result.invoiceDate = parseSlashDDMMYYYY(jjDateField[1]);
  } else if (simpleDateField) {
    result.invoiceDate = parseSlashDDMMYYYY(simpleDateField[1]);
  } else {
    // Last resort: any DD/MM/YYYY date
    const anyDate = text.match(/(\d{2}\/\d{2}\/20\d{2})/);
    if (anyDate) result.invoiceDate = parseSlashDDMMYYYY(anyDate[1]);
  }

  if (!result.invoiceDate && fileName) {
    const fnDateMatch = fileName.match(/(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[_\s]*(\d{1,2})/i);
    if (fnDateMatch) {
      let m = fnDateMatch[1].toLowerCase();
      const monMap: any = {jan:'01',feb:'02',mar:'03',apr:'04',may:'05',jun:'06',jul:'07',aug:'08',sep:'09',oct:'10',nov:'11',dec:'12'};
      if (monMap[m]) result.invoiceDate = `2026-${monMap[m]}-${fnDateMatch[2].padStart(2, '0')}`;
    }
  }

  // --- TOTAL AMOUNT PARSING ---
  const lines = text.split("\n");

  // Method 1: "Total GBP Incl. VAT  339.40" on same line (Express Foodservice)
  const totalInclVat = text.match(
    /Total\s+GBP\s+Incl\.?\s*VAT\s*[£$]?\s*([\d,]+\.\d{2})/i,
  );

  // Method 2: "TOTAL  £348.32" or "TOTAL  360.02" on same line (Herbies)
  const totalSameLine = text.match(/\bTOTAL\b\s*[£$]\s*([\d,]+\.\d{2})/i);

  // Method 3: JJ Food Service format: "298.83TOTAL0.00£ 298.83"
  // The final total appears AFTER "TOTAL" as "£ NNN.NN"
  const jjTotalFormat = text.match(/TOTAL[\s\S]{0,20}?£\s*([\d,]+\.\d{2})/i);

  // Method 4: "Invoice Total" as column header — scan next lines for the last decimal number
  // N&B Foods: "... Invoice Total\n...\n0.00  52.98  0.00  52.98"
  let invoiceTotalFromHeader: number | null = null;
  for (let i = 0; i < lines.length; i++) {
    if (/Invoice\s+Total/i.test(lines[i])) {
      // Scan next 3 lines for numbers, take last number from first line that has them
      for (let j = i + 1; j <= i + 3 && j < lines.length; j++) {
        const nums = lines[j].match(/[\d,]+\.\d{2}/g);
        if (nums && nums.length > 0) {
          invoiceTotalFromHeader = parseFloat(
            nums[nums.length - 1].replace(/,/g, ""),
          );
          break;
        }
      }
      break;
    }
  }

  // Method 5: "Amount Due £xxx"
  const amountDue = text.match(/Amount\s*Due\s*[£$]?\s*([\d,]+\.\d{2})/i);

  if (!result.totalAmount) {
    const poundMatches = [...text.matchAll(/[£$]\s*([\d,]+\.\d{2})/g)];
    if (poundMatches.length > 0) {
      const amounts = poundMatches.map(m => parseFloat(m[1].replace(/,/g, '')));
      result.totalAmount = Math.max(...amounts);
    }
  }

  if (totalInclVat) {
    result.totalAmount = parseFloat(totalInclVat[1].replace(/[£$,]/g, ""));
  } else if (jjTotalFormat) {
    result.totalAmount = parseFloat(jjTotalFormat[1].replace(/,/g, ""));
  } else if (totalSameLine) {
    result.totalAmount = parseFloat(totalSameLine[1].replace(/,/g, ""));
  } else if (invoiceTotalFromHeader !== null) {
    result.totalAmount = invoiceTotalFromHeader;
  } else if (amountDue) {
    result.totalAmount = parseFloat(amountDue[1].replace(/,/g, ""));
  } else {
    const totalGbp = text.match(/Total\s+GBP\s*[£$]?\s*([\d,]+\.\d{2})/i);
    if (totalGbp) result.totalAmount = parseFloat(totalGbp[1].replace(/,/g, ""));
  }

  return result;
}

function parseInvoiceText(text: string, platform: string | null) {
  const result: any = {};

  // Generic patterns that work across Just Eat, Deliveroo, Uber Eats
  const patterns = {
    totalOrders: [
      /Number\s*of\s*orders\s*(\d+)/i,
      /total\s*orders?\s*:?\s*(\d+)/i,
      /no\.?\s*of\s*orders?\s*:?\s*(\d+)/i,
    ],
    totalAmount: [
      /Total\s*sales\s*[£$]?\s*([\d,]+\.?\d*)/i,
      /total\s*(sales?|revenue|amount|gross)\s*:?\s*[£$]?\s*([\d,]+\.?\d*)/i,
      /gross\s*(sales?|revenue)\s*:?\s*[£$]?\s*([\d,]+\.?\d*)/i,
      /subtotal\s*:?\s*[£$]?\s*([\d,]+\.?\d*)/i,
    ],
    commission: [
      /Commission[^£$]*[£$]\s*([\d,]+\.?\d*)\s*\n(?:.*?\(VAT.*?\))?\s*[£$]\s*([\d,]+\.?\d*)/i,
      /Commission[\s\S]{1,100}?(?:\n|\r)[£$]\s*([\d,]+\.?\d*)/i,
      /Commission.*?\n.*?[£$]\s*([\d,]+\.?\d*)/i,
      /service\s*fee\s*:?\s*[£$]?\s*([\d,]+\.?\d*)/i,
      /platform\s*fee\s*:?\s*[£$]?\s*([\d,]+\.?\d*)/i,
    ],
    vat: [
      /VAT\s*[£$]\s*([\d,]+\.?\d*)/i,
      /VAT£([\d,]+\.?\d*)/i,
      /tax\s*:?\s*[£$]?\s*([\d,]+\.?\d*)/i,
    ],
    netPaid: [
      /You\s*will\s*receive[\s\S]{1,50}?[£$]\s*([\d,]+\.?\d*)/i,
      /net\s*(payment|paid|payout)\s*:?\s*[£$]?\s*([\d,]+\.?\d*)/i,
      /Your\s*account\s*balance\s*[£$]\s*([\d,]+\.?\d*)/i,
    ],
    invoiceDate: [/Invoice\s*Date\s*(\d{1,2}\s+[A-Za-z]+\s+\d{4})/i],
  };

  for (const [field, pats] of Object.entries(patterns)) {
    for (const pat of pats) {
      const match = text.match(pat);
      if (match) {
        const val = match[match.length - 1].replace(/,/g, "");
        if (field === "totalOrders") result[field] = parseInt(val);
        else if (field === "invoiceDate") result[field] = val;
        else result[field] = parseFloat(val);
        break;
      }
    }
  }

  return result;
}

function parseJustEatInvoice(text: string) {
  const result: any = {};

  const dateMatch = text.match(
    /(\d{1,2}\s+[A-Za-z]+\s+\d{4})\s*(?:-|to)\s*(\d{1,2}\s+[A-Za-z]+\s+\d{4})/i,
  );
  if (dateMatch) {
    result.weekStart = new Date(dateMatch[1] + " UTC");
    result.weekEnd = new Date(dateMatch[2] + " 23:59:59 UTC");
  }

  const ordersMatch = text.match(/Number of orders\s+(\d+)/i);
  if (ordersMatch) result.totalOrders = parseInt(ordersMatch[1], 10);

  const salesMatch = text.match(/Total sales[\s\n]+£([\d,]+\.?\d*)/i);
  if (salesMatch)
    result.grossSales = parseFloat(salesMatch[1].replace(/,/g, ""));

  const cashMatch = text.match(/\d+\s+cash orders totalling[\s\n]+£([\d,]+\.?\d*)/i);
  if (cashMatch) result.cashOrders = parseFloat(cashMatch[1].replace(/,/g, ""));

  const commMatch = text.match(
    /14% Commission[\s\S]*?\)[\s\n]*£([\d,]+\.?\d*)/i,
  );
  if (commMatch) result.commission = parseFloat(commMatch[1].replace(/,/g, ""));

  const netMatch = text.match(/receive from Just Eat[\s\n]+£([\d,]+\.?\d*)/i);
  if (netMatch) result.netPaid = parseFloat(netMatch[1].replace(/,/g, ""));

  const vatMatch = text.match(/^VAT[\s\n]*£([\d,]+\.?\d*)/im);
  if (vatMatch) result.vat = parseFloat(vatMatch[1].replace(/,/g, ""));

  const lines = text.split("\n");
  let topRankTotal = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.includes("Top Rank")) {
      const str = lines.slice(i, i + 3).join(" ");
      const m = str.match(/\)[\s]*£([\d,]+\.?\d*)/);
      if (m) topRankTotal += parseFloat(m[1].replace(/,/g, ""));
    }
  }

  if (topRankTotal > 0) result.adSpends = topRankTotal;
  
  // Consolidate everything else into otherFees
  result.otherFees = parseFloat((result.grossSales - (result.cashOrders || 0) - (result.commission || 0) - (result.adSpends || 0) - result.netPaid).toFixed(2));
  if (isNaN(result.otherFees)) result.otherFees = 0;

  return result;
}

function parseUberEatsInvoice(text: string) {
  const result: any = {};

  // Normalize: replace en-dash (–), em-dash (—), and similar unicode dashes with a regular hyphen
  const t = text.replace(/[–—‒―]/g, "-");

  // --- STORE DETECTION ---
  if (/TASTY\s*BUN/i.test(t)) result.store = "Tasty Bun";
  else if (/HERBIES/i.test(t)) result.store = "Herbies Pizza";
  else if (/HUNGRY\s*BIRDS/i.test(t)) result.store = "Hungry Birds";

  // --- DATE PARSING ---
  // 1. Single month range: Oct 12 - 18, 2026 (NEW Uber Eats format)
  const singleMonthRange = t.match(
    /\b([A-Za-z]{3,9})\s+(\d{1,2})\s*-\s*(\d{1,2}),?\s+(\d{4})\b/i
  );
  // 2. Day-first single month range: 12 - 18 Oct 2026
  const dayFirstRange = t.match(
    /\b(\d{1,2})\s*-\s*(\d{1,2})\s+([A-Za-z]{3,9}),?\s+(\d{4})\b/i
  );
  // 3. Two month range: Sep 28 - Oct 4, 2026
  const shortDateMatch = t.match(
    /([A-Za-z]{3,9})\s+(\d{1,2})\s*-\s*([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})/i
  );
  // 4. Two month day-first: 28 Sep - 4 Oct 2026
  const shortDateMatch2 = t.match(
    /(\d{1,2})\s+([A-Za-z]{3,9})\s*-\s*(\d{1,2})\s+([A-Za-z]{3,9}),?\s+(\d{4})/i
  );
  // 5. Slash dates: MM/DD/YYYY - MM/DD/YYYY
  const slashDateMatch = t.match(
    /(\d{1,2}\/\d{1,2}\/\d{4})\s*-\s*(\d{1,2}\/\d{1,2}\/\d{4})/
  );

  const cleanMonth = (mStr: string) => {
    const m = mStr.match(/(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*/i);
    return m ? m[0] : mStr;
  };

  if (singleMonthRange) {
    const m = cleanMonth(singleMonthRange[1]), d1 = singleMonthRange[2], d2 = singleMonthRange[3], y = singleMonthRange[4];
    result.weekStart = new Date(`${m} ${d1}, ${y} 00:00:00 UTC`);
    result.weekEnd = new Date(`${m} ${d2}, ${y} 23:59:59 UTC`);
    if (!isNaN(result.weekEnd.getTime())) result.invoiceDate = result.weekEnd.toISOString().split('T')[0];
  } else if (dayFirstRange) {
    const d1 = dayFirstRange[1], d2 = dayFirstRange[2], m = cleanMonth(dayFirstRange[3]), y = dayFirstRange[4];
    result.weekStart = new Date(`${m} ${d1}, ${y} 00:00:00 UTC`);
    result.weekEnd = new Date(`${m} ${d2}, ${y} 23:59:59 UTC`);
    if (!isNaN(result.weekEnd.getTime())) result.invoiceDate = result.weekEnd.toISOString().split('T')[0];
  } else if (shortDateMatch) {
    const m1 = cleanMonth(shortDateMatch[1]), d1 = shortDateMatch[2], m2 = cleanMonth(shortDateMatch[3]), d2 = shortDateMatch[4], y = shortDateMatch[5];
    result.weekStart = new Date(`${m1} ${d1}, ${y} 00:00:00 UTC`);
    result.weekEnd = new Date(`${m2} ${d2}, ${y} 23:59:59 UTC`);
    if (!isNaN(result.weekEnd.getTime())) result.invoiceDate = result.weekEnd.toISOString().split('T')[0];
  } else if (shortDateMatch2) {
    const d1 = shortDateMatch2[1], m1 = cleanMonth(shortDateMatch2[2]), d2 = shortDateMatch2[3], m2 = cleanMonth(shortDateMatch2[4]), y = shortDateMatch2[5];
    result.weekStart = new Date(`${d1} ${m1} ${y} 00:00:00 UTC`);
    result.weekEnd = new Date(`${d2} ${m2} ${y} 23:59:59 UTC`);
    if (!isNaN(result.weekEnd.getTime())) result.invoiceDate = result.weekEnd.toISOString().split('T')[0];
  } else {
    const singleDate = t.match(
      /(\d{1,2}\s+[A-Za-z]+\s+\d{4}|[A-Za-z]+\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2})/
    );
    if (singleDate) result.invoiceDate = singleDate[1].replace(/,/g, "");
  }

  // Ensure weekStart is valid if weekEnd is present
  if ((!result.weekStart || isNaN(result.weekStart.getTime())) && result.weekEnd && !isNaN(result.weekEnd.getTime())) {
    result.weekStart = getWeekStart(result.weekEnd);
  }

  // --- FINANCIALS ---
  // Gross Sales / Earnings (new format: "Gross Sales\nSales (incl. tax)...\n£865.39")
  const earningsMatch = t.match(/(?:Gross\s*Sales|Earnings|Total\s*Sales)[\s\S]{0,80}?[£$]\s*([\d,]+\.\d{2})/i);
  if (earningsMatch)
    result.grossSales = parseFloat(earningsMatch[1].replace(/,/g, ""));

  // Uber Fees / Marketplace Fee -> commission (Net Marketplace Fee: £48.81)
  const uberFeesMatch = t.match(
    /(?:Uber\s*Fees|Marketplace\s*Fee|Net\s*Marketplace\s*Fee)[\s\S]{0,60}?-?[£$]\s*([\d,]+\.\d{2})/i
  );
  if (uberFeesMatch)
    result.commission = Math.abs(parseFloat(uberFeesMatch[1].replace(/,/g, "")));

  // Total payout / Net sales -> netPaid (Total payout: £366.33)
  const payoutMatch = t.match(
    /(?:Total\s*payout|Bank\s*payout|Net\s*sales)[\s\S]{0,35}?[£$]\s*([\d,]+\.\d{2})/i
  );
  if (payoutMatch)
    result.netPaid = parseFloat(payoutMatch[1].replace(/,/g, ""));

  // Orders: sum across delivery breakdown or take settled orders
  let totalOrderCount = 0;
  const orderMatches = [...t.matchAll(/(\d+)\s*orders\b/gi)];
  if (orderMatches.length > 0) {
    for (const m of orderMatches) totalOrderCount += parseInt(m[1], 10);
    if (totalOrderCount > 0) result.totalOrders = totalOrderCount;
  }
  const settledMatch = t.match(/Settled\s*orders[\s\S]{0,5}?(\d+)/i);
  if (settledMatch) result.totalOrders = parseInt(settledMatch[1], 10);

  if (!result.totalOrders || result.totalOrders === 0) {
    const txMatches = [...t.matchAll(/\b([A-Z0-9]{5})\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2}/gi)];
    if (txMatches.length > 0) {
      result.totalOrders = txMatches.length;
    }
  }

  // Offers on items (incl. tax)
  const offersMatch = t.match(
    /Offers\s*on\s*items(?:[^\n£$]*)\s*-?[£$]\s*([\d,]+\.\d{2})/i
  );
  if (offersMatch)
    result.offersOnItems = Math.abs(parseFloat(offersMatch[1].replace(/,/g, "")));

  // Offer Redemption Fee (incl. tax)
  const offerRedemptionMatch = t.match(
    /Offer\s*Redemption\s*Fee(?:[^\n£$]*)\s*-?[£$]\s*([\d,]+\.\d{2})/i
  );
  if (offerRedemptionMatch)
    result.offerRedemptionFee = Math.abs(parseFloat(offerRedemptionMatch[1].replace(/,/g, "")));

  // Ad Spends (incl. tax)
  const adSpendsMatch = t.match(
    /Ad\s*Spend(?:s)?(?:[^\n£$]*)\s*-?[£$]\s*([\d,]+\.\d{2})/i
  );
  if (adSpendsMatch)
    result.adSpends = Math.abs(parseFloat(adSpendsMatch[1].replace(/,/g, "")));

  // Total Marketing (sum of offers + redemption + ads)
  if (result.offersOnItems || result.offerRedemptionFee || result.adSpends) {
    result.marketing = (result.offersOnItems || 0) + (result.offerRedemptionFee || 0) + (result.adSpends || 0);
  }

  // Amendments / Other payments
  const amendMatch = t.match(
    /(?:Amendments|Other\s*payments)[\s\S]{0,30}?-?[£$]\s*([\d,]+\.\d{2})/i
  );
  if (amendMatch)
    result.otherPayments = Math.abs(parseFloat(amendMatch[1].replace(/,/g, "")));

  return result;
}


function parseDeliverooInvoice(text: string) {
  const result: any = {};

  const issueMatch = text.match(/Issue date:.*?(\d{4})/i);
  const yr = issueMatch ? issueMatch[1] : new Date().getFullYear();
  const dateMatch = text.match(
    /Period covered:.*?,?\s*(\d{1,2}\s+[A-Za-z]+).*?-\s*.*?,?\s*(\d{1,2}\s+[A-Za-z]+)/i,
  );
  if (dateMatch) {
    result.weekStart = new Date(dateMatch[1] + ` ${yr} UTC`);
    result.weekEnd = new Date(dateMatch[2] + ` ${yr} 23:59:59 UTC`);
  }

  const salesMatch = text.match(/Total Order Value[^\d]+([\d,]+\.\d{2})/i);
  if (salesMatch) result.grossSales = parseFloat(salesMatch[1].replace(/,/g, ''));

  const netMatch =
    text.match(/Total payable to site[^\d]+([\d,]+\.\d{2})/i) ||
    text.match(/Total payable to[^\d]+([\d,]+\.\d{2})/i);
  if (netMatch) result.netPaid = parseFloat(netMatch[1].replace(/,/g, ''));

  let totalOrders = 0;
  const pickupMatch = text.match(/Pickup.*?(\d{1,4})[^\d]/i);
  if (pickupMatch) totalOrders += parseInt(pickupMatch[1], 10);
  const marketMatch = text.match(/Marketplace\+.*?(\d{1,4})[^\d]/i);
  if (marketMatch) totalOrders += parseInt(marketMatch[1], 10);
  if (totalOrders > 0) result.totalOrders = totalOrders;

  const commMatch = text.match(/Deliveroo Commission.*?([\d,]+\.\d{2}).*?([\d,]+\.\d{2}).*?([\d,]+\.\d{2})/i);
  if (commMatch) result.commission = parseFloat(commMatch[3].replace(/,/g, ''));

  const netChargesMatch = text.match(/Deliveroo net charges.*?([\d,]+\.\d{2}).*?([\d,]+\.\d{2}).*?([\d,]+\.\d{2})/i);
  if (netChargesMatch) result.vat = parseFloat(netChargesMatch[2].replace(/,/g, ''));

  const marketerMatch = text.match(/Marketer Adverts.*?([\d,]+\.\d{2})/i);
  if (marketerMatch) result.topRankFee = Math.abs(parseFloat(marketerMatch[1].replace(/,/g, '')));

  let refunds = 0;
  const custRefundMatch = text.match(/Customer refund.*?([\d,]+\.\d{2})/i);
  if (custRefundMatch) refunds += Math.abs(parseFloat(custRefundMatch[1].replace(/,/g, '')));
  const voucherMatch = text.match(/Restaurant funded voucher promotion.*?([\d,]+\.\d{2})/i);
  if (voucherMatch) refunds += Math.abs(parseFloat(voucherMatch[1].replace(/,/g, '')));
  if (refunds > 0) result.refunds = refunds;

  let otherFees = 0;
  const bagFeeMatch = text.match(/Bag fee.*?([\d,]+\.\d{2})/i);
  if (bagFeeMatch) otherFees += Math.abs(parseFloat(bagFeeMatch[1].replace(/,/g, '')));
  const deliveryFeeMatch = text.match(/Marketplace\+ delivery fee.*?([\d,]+\.\d{2})/i);
  if (deliveryFeeMatch) otherFees += Math.abs(parseFloat(deliveryFeeMatch[1].replace(/,/g, '')));
  if (otherFees > 0) result.otherFees = otherFees;

  return result;
}
