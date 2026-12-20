import { z } from 'zod'
import { formats } from './google'
import { productCode } from './private'

export const file = z.object({
  size: z
    .number()
    .int()
    .min(1)
    .max(30 * 1024 * 1024),
  type: z.string().refine((value) => Object.hasOwn(formats, value)),
})
export const product = z.object({
  code: z.string().regex(productCode),
  files: z
    .array(file)
    .min(1)
    .max(13)
    .refine((files) =>
      files.every((f, i) =>
        f.type.startsWith('image/') ? i < 12 : i > 0 && i === files.length - 1,
      ),
    ),
})
