import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { isAdminAuthenticated } from '@/lib/auth'
import { product } from '@/lib/quick-upload/validation'
import { IntakeError, intakeBatch } from '@/lib/quick-upload/private-store'

const input = product.extend({ action: z.enum(['begin', 'finish']) })
const reply = (data: object, status = 200) =>
  NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })

export async function POST(req: NextRequest) {
  if (
    req.headers.get('origin') !== req.nextUrl.origin ||
    req.headers.get('x-acs-upload') !== '1' ||
    !(await isAdminAuthenticated())
  )
    return reply({ error: 'Sign in to ACS Admin again.' }, 403)
  const parsed = input.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return reply({ error: 'Check product ID, file sizes and types.' }, 400)
  const { action, code, files } = parsed.data
  try {
    return reply(await intakeBatch(action, code, files))
  } catch (error) {
    return reply(
      {
        error:
          error instanceof IntakeError
            ? error.message
            : 'Cannot reach private storage. Retry this product.',
      },
      503,
    )
  }
}
