export async function preparePhoto(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('اختر صورة JPEG أو PNG أو WebP.')
  if (file.size > 10 * 1024 * 1024) throw new Error('حجم الصورة يتجاوز ١٠ ميغابايت.')
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('تعذر فتح هذه الصورة.') })
  try {
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('تعذر تجهيز الصورة.')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.86))
    if (!blob) throw new Error('تعذر حفظ الصورة.')
    const sample = document.createElement('canvas')
    const sampleSize = 64
    sample.width = sample.height = sampleSize
    const sampleCtx = sample.getContext('2d')
    sampleCtx?.drawImage(canvas, 0, 0, sampleSize, sampleSize)
    const pixels = sampleCtx?.getImageData(0, 0, sampleSize, sampleSize).data
    const suggestion = pixels ? inspectPixels(pixels, sampleSize) : ''
    const message = Math.min(bitmap.width, bitmap.height) < 320
      ? 'الصورة صغيرة وقد يصعب تمييز الحفرية فيها.'
      : suggestion
    return {
      file: new File([blob], 'report.jpg', { type: 'image/jpeg' }),
      qualityHint: message ? `فحص أساسي · ${message}` : 'فحص أساسي · أبعاد الصورة وإضاءتها ملائمتان مبدئيًا.',
    }
  } finally {
    bitmap.close()
  }
}

function inspectPixels(pixels: Uint8ClampedArray, size: number) {
  const luminance = new Float32Array(size * size)
  let sum = 0
  for (let i = 0; i < luminance.length; i++) {
    luminance[i] = pixels[i * 4] * .2126 + pixels[i * 4 + 1] * .7152 + pixels[i * 4 + 2] * .0722
    sum += luminance[i]
  }
  const light = sum / luminance.length
  if (light < 32 || light > 242) return 'إضاءة الصورة قد تُخفي التفاصيل. جرّب التصوير من مكان آمن بإضاءة متوازنة.'
  let edges = 0
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const i = y * size + x
      const edge = luminance[i - size] + luminance[i + size] + luminance[i - 1] + luminance[i + 1] - 4 * luminance[i]
      edges += edge * edge
    }
  }
  return edges / (size - 2) ** 2 < 15 ? 'التفاصيل قليلة وقد تكون الصورة غير واضحة. حاول تثبيت الكاميرا.' : ''
}
