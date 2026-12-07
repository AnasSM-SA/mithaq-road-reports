import { readFile } from 'node:fs/promises'
import { assessText } from '../supabase/functions/_shared/gemini.ts'
import { assessPhoto } from '../supabase/functions/_shared/vision.ts'

const isImageCheck = process.argv[2] === '--image'

// Consume a secret only from stdin. The interactive terminal never echoes it.
const input = process.stdin
if (input.isTTY) input.setRawMode(true)
input.setEncoding('utf8')
console.log(`Ready for ${isImageCheck ? 'an OpenAI' : 'a Gemini'} key on hidden stdin.`)
const key = await new Promise((resolve, reject) => {
  let buffer = ''
  const timer = setTimeout(() => done(null), 60000)
  function done(value) {
    clearTimeout(timer)
    input.removeListener('data', read)
    if (input.isTTY) input.setRawMode(false)
    input.pause()
    if (value) resolve(value.trim())
    else reject(new Error('No key received.'))
  }
  function read(chunk) {
    buffer += chunk
    if (/[\r\n]/.test(buffer)) done(buffer.split(/[\r\n]/)[0])
  }
  input.on('data', read)
  input.resume()
})

async function imageCheck() {
  const imagePath = process.argv[3] ?? new URL('../public/riyadh-street.jpg', import.meta.url)
  const file = await readFile(imagePath)
  const mimeType = /\.jpe?g$/i.test(imagePath.toString()) ? 'image/jpeg' : 'image/png'
  return assessPhoto(key, file, mimeType)
}

const check = isImageCheck ? 'image' : 'text'
try {
  const value = await (isImageCheck ? imageCheck() : assessText(key, 'اختبار تقني تجريبي. حفرية مكشوفة تعيق مسار المركبات.', 'main'))
  console.log(JSON.stringify({ check, result: 'passed', output: value }))
} catch (error) {
  console.log(JSON.stringify({ check, result: 'failed', error: error?.reason ?? error?.cause?.code ?? error?.name, http: error?.status }))
  process.exitCode = 1
}
