import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { searchParams } = req.nextUrl
  const clientId = session.user.role === 'admin' ? searchParams.get('clientId') : session.user.clientId
  if (!clientId) return NextResponse.json({ error: 'Client ID required' }, { status: 400 })

  const staff = await prisma.staff.findMany({
    where: { clientId },
    orderBy: { name: 'asc' },
  })
  return NextResponse.json(staff)
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json()
  const clientId = session.user.role === 'admin' ? body.clientId : session.user.clientId
  if (!clientId) return NextResponse.json({ error: 'Client ID required' }, { status: 400 })

  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name) return NextResponse.json({ error: 'Staff name is required' }, { status: 400 })

  const existing = await prisma.staff.findFirst({
    where: { clientId, name },
  })
  if (existing) {
    return NextResponse.json({ error: `Staff member "${existing.name}" already exists.` }, { status: 409 })
  }

  const parsedHourly = body.hourlyRate !== undefined && body.hourlyRate !== null && body.hourlyRate !== ''
    ? parseFloat(body.hourlyRate)
    : null
  const parsedWeekly = body.weeklyWage !== undefined && body.weeklyWage !== null && body.weeklyWage !== ''
    ? parseFloat(body.weeklyWage)
    : null

  const staffMember = await prisma.staff.create({
    data: {
      clientId,
      name,
      role: typeof body.role === 'string' && body.role.trim() ? body.role.trim() : null,
      hourlyRate: parsedHourly !== null && !isNaN(parsedHourly) ? parsedHourly : null,
      weeklyWage: parsedWeekly !== null && !isNaN(parsedWeekly) ? parsedWeekly : null,
    },
  })
  return NextResponse.json(staffMember, { status: 201 })
}
