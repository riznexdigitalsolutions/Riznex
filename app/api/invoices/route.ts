import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { writeFile, mkdir, unlink } from 'fs/promises'
import path from 'path'
import crypto from 'crypto'

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { searchParams } = req.nextUrl
  const clientId = session.user.role === 'admin' ? searchParams.get('clientId') : session.user.clientId
  const type = searchParams.get('type')
  const platform = searchParams.get('platform')
  const from = searchParams.get('from')
  const to = searchParams.get('to')
  const is2025 = searchParams.get('is2025') === 'true'
  if (!clientId) return NextResponse.json({ error: 'Client ID required' }, { status: 400 })

  const where: any = { clientId, is2025 }
  if (type) where.type = type

  const andClauses: any[] = []

  // Date condition: if from/to specified, filter with a 7-day lookback for platform statements
  if (from || to) {
    const dateCondition: any = {}
    if (from) {
      const dateFrom = new Date(from)
      const queryFrom = new Date(dateFrom.getTime() - 7 * 24 * 60 * 60 * 1000)
      dateCondition.gte = queryFrom
    }
    if (to) {
      const t = new Date(to)
      t.setUTCHours(23, 59, 59, 999)
      dateCondition.lte = t
    }
    andClauses.push({
      OR: [
        { invoiceDate: dateCondition },
        { invoiceDate: null }
      ]
    })
  }

  if (platform) {
    const platforms = platform.split(',').map(p => p.trim()).filter(Boolean)
    const platformORs: any[] = []
    platforms.forEach(p => {
      if (p === 'Herbies POS' || (p.includes('Herbies') && p.includes('POS'))) {
        platformORs.push(
          { platform: 'Herbies Pizza POS' },
          { platform: { contains: 'Herbies Pizza POS' } },
          { platform: { contains: 'Herbies POS' } }
        )
      } else if (p === 'Tasty Bun POS' || (p.includes('Tasty') && p.includes('POS'))) {
        platformORs.push(
          { platform: 'Tasty Bun POS' },
          { platform: { contains: 'Tasty Bun POS' } }
        )
      } else if (p === 'POS') {
        platformORs.push(
          { platform: { contains: 'POS' } },
          { type: 'pos' }
        )
      } else if (p.includes('Deliveroo')) {
        platformORs.push({ platform: { contains: 'Deliveroo' } })
      } else if (p.includes('Just Eat')) {
        platformORs.push({ platform: { contains: 'Just Eat' } })
      } else if (p.includes('Uber Eats') || p.includes('Uber')) {
        platformORs.push({ platform: { contains: 'Uber' } })
      } else if (p.includes('Cash')) {
        platformORs.push({ platform: { contains: 'Cash' } })
      } else if (p.includes('Card')) {
        platformORs.push({ platform: { contains: 'Card' } })
      } else if (p.includes('Web')) {
        platformORs.push({ platform: { contains: 'Web' } })
      } else {
        platformORs.push({ platform: { contains: p } })
      }
    })
    if (platformORs.length > 0) {
      andClauses.push({ OR: platformORs })
    }
  }

  if (andClauses.length > 0) {
    where.AND = andClauses
  }

  const invoices = await prisma.invoice.findMany({
    where,
    select: {
      id: true,
      clientId: true,
      supplierId: true,
      type: true,
      platform: true,
      fileName: true,
      filePath: true,
      fileType: true,
      fileHash: true,
      amount: true,
      invoiceDate: true,
      ocrStatus: true,
      notes: true,
      sourceInvoiceId: true,
      is2025: true,
      createdAt: true,
      updatedAt: true,
      supplier: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: 'desc' },
  })
  return NextResponse.json(invoices)
}

import { PDFDocument } from 'pdf-lib'

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const formData = await req.formData()
  const files = formData.getAll('file') as File[]
  const clientId = session.user.role === 'admin'
    ? (formData.get('clientId') as string)
    : session.user.clientId!
  const type = formData.get('type') as string || 'supplier'
  const supplierId = formData.get('supplierId') as string | null
  const platform = formData.get('platform') as string | null
  const invoiceDate = formData.get('invoiceDate') as string | null
  const amount = formData.get('amount') as string | null
  const is2025 = formData.get('is2025') === 'true'

  if (!files || files.length === 0) return NextResponse.json({ error: 'File required' }, { status: 400 })

  let finalBuffer: Buffer
  let finalFileName: string
  let finalFileType: string

  if (files.length === 1) {
    const file = files[0]
    finalBuffer = Buffer.from(await file.arrayBuffer())
    finalFileName = file.name
    finalFileType = file.type.includes('pdf') ? 'pdf' : 'image'
  } else {
    // Merge multiple images/pdfs into a single PDF
    const pdfDoc = await PDFDocument.create()
    for (const file of files) {
      const buffer = Buffer.from(await file.arrayBuffer())
      if (file.type.includes('pdf')) {
        const doc = await PDFDocument.load(buffer)
        const copiedPages = await pdfDoc.copyPages(doc, doc.getPageIndices())
        copiedPages.forEach(page => pdfDoc.addPage(page))
      } else if (file.type.includes('jpeg') || file.type.includes('jpg')) {
        const image = await pdfDoc.embedJpg(buffer)
        const page = pdfDoc.addPage([image.width, image.height])
        page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height })
      } else if (file.type.includes('png')) {
        const image = await pdfDoc.embedPng(buffer)
        const page = pdfDoc.addPage([image.width, image.height])
        page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height })
      }
    }
    finalBuffer = Buffer.from(await pdfDoc.save())
    finalFileName = `merged_invoice_${Date.now()}.pdf`
    finalFileType = 'pdf'
  }

  const hash = crypto.createHash('sha256').update(finalBuffer).digest('hex')

  const existingExact = await prisma.invoice.findFirst({
    where: { clientId, fileHash: hash },
    select: {
      id: true,
      type: true,
      platform: true,
      fileName: true,
      invoiceDate: true,
    }
  })

  if (existingExact) {
    const tabName = existingExact.type === 'pos' ? 'In-Store POS Invoices' : (existingExact.type === 'platform' ? 'Uber Eats, Just Eat, Deliveroo Invoices' : 'Supplier Purchases Invoices')
    const dateStr = existingExact.invoiceDate ? new Date(existingExact.invoiceDate).toLocaleDateString('en-GB', { timeZone: 'UTC' }) : 'Unknown Date'
    return NextResponse.json({ 
      error: `Duplicate file detected: This file already exists in your records as "${existingExact.fileName}" under the "${tabName}" tab (Platform: ${existingExact.platform || 'N/A'}, Date: ${dateStr}). Please check that you selected the correct file in your file chooser.` 
    }, { status: 409 })
  }

  const uploadsDir = path.join(process.cwd(), 'public', 'uploads', clientId)
  await mkdir(uploadsDir, { recursive: true })
  const fileName = `${Date.now()}-${finalFileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`
  const filePath = path.join(uploadsDir, fileName)
  await writeFile(filePath, finalBuffer)

  const publicPath = `/uploads/${clientId}/${fileName}`

  const invoice = await prisma.invoice.create({
    data: {
      clientId,
      supplierId: supplierId || null,
      type,
      platform: platform || null,
      fileName: finalFileName,
      filePath: publicPath,
      fileType: finalFileType,
      fileHash: hash,
      fileData: finalBuffer.toString('base64') as any,
      amount: amount ? parseFloat(amount) : null,
      invoiceDate: invoiceDate ? new Date(invoiceDate) : null,
      ocrStatus: 'pending',
      is2025,
    },
    select: {
      id: true,
      clientId: true,
      supplierId: true,
      type: true,
      platform: true,
      fileName: true,
      filePath: true,
      fileType: true,
      fileHash: true,
      amount: true,
      invoiceDate: true,
      ocrStatus: true,
      notes: true,
      sourceInvoiceId: true,
      is2025: true,
      createdAt: true,
      updatedAt: true,
      supplier: { select: { id: true, name: true } },
    }
  })

  return NextResponse.json(invoice, { status: 201 })
}

export async function DELETE(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const clientId = session.user.role === 'admin' ? null : session.user.clientId

  const body = await req.json().catch(() => null)
  if (!body || !Array.isArray(body.ids)) return NextResponse.json({ error: 'Invalid body' }, { status: 400 })

  const invoices = await prisma.invoice.findMany({
    where: { 
      id: { in: body.ids }, 
      ...(clientId ? { clientId } : {})
    },
    select: {
      id: true,
      filePath: true,
    }
  })

  const validIds = invoices.map(i => i.id)
  
  if (validIds.length > 0) {
    await prisma.sale.deleteMany({ where: { invoiceId: { in: validIds } } })
    await prisma.expense.deleteMany({ where: { invoiceId: { in: validIds } } })
    await prisma.staffWage.deleteMany({ where: { invoiceId: { in: validIds } } })
    await prisma.invoice.deleteMany({ where: { sourceInvoiceId: { in: validIds } } })

    for (const inv of invoices) {
      if (inv.filePath) {
        const absoluteFilePath = path.join(process.cwd(), 'public', inv.filePath)
        try { await unlink(absoluteFilePath) } catch (e) {}
      }
    }

    await prisma.invoice.deleteMany({ where: { id: { in: validIds } } })
  }

  return NextResponse.json({ success: true, count: validIds.length })
}
