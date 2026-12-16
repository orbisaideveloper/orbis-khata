const paperWidth = 210
const imageWidth = 190
const numberedImageHeight = 270
const rasterWidth = 720
export const landscapeA4RasterWidth = 1050
export const numberedA4LandscapeHeight = Math.floor(183 * landscapeA4RasterWidth / 277)
export const numberedA4SheetHeight = Math.floor(numberedImageHeight * rasterWidth / imageWidth)

/** Render locally so Bengali/Hindi shaping and the selected paper design survive sharing. */
export async function createBillPdf(sheets: HTMLElement[], name: string, numbered = false, orientation: 'portrait' | 'landscape' = 'portrait'): Promise<File> {
  if (!sheets.length) throw new Error('BILL_PREVIEW_REQUIRED')
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')])
  await document.fonts?.ready
  const landscape = orientation === 'landscape'
  const sheetWidth = landscape ? 297 : paperWidth
  const availableWidth = landscape ? 277 : imageWidth
  const portraitHeight = numbered ? numberedImageHeight : 277
  const availableHeight = landscape ? 183 : portraitHeight
  const captureWidth = landscape ? landscapeA4RasterWidth : rasterWidth
  const pdf = new jsPDF({ orientation, unit: 'mm', format: 'a4', compress: true })
  async function append(index: number): Promise<void> {
    const sheet = sheets[index]
    const canvas = await html2canvas(sheet, {
      scale: 1.5, backgroundColor: '#ffffff', logging: false, allowTaint: false,
      width: captureWidth, height: sheet.offsetHeight, windowWidth: Math.max(1000, captureWidth),
      onclone: (_document, element) => { element.style.zoom = '1'; element.style.boxShadow = 'none'; element.style.margin = '0' },
    })
    if (index > 0) pdf.addPage()
    const width = Math.min(availableWidth, availableHeight * canvas.width / canvas.height)
    const height = width * canvas.height / canvas.width
    pdf.addImage(canvas.toDataURL('image/jpeg', .94), 'JPEG', (sheetWidth - width) / 2, 10, width, height)
    if (numbered) {
      pdf.setFontSize(9)
      pdf.setTextColor(64, 76, 91)
      pdf.text(`${index + 1} / ${sheets.length}`, sheetWidth - 10, landscape ? 198 : 285, { align: 'right' })
    }
    canvas.width = 0
    canvas.height = 0
    if (index + 1 < sheets.length) await append(index + 1)
  }
  await append(0)
  const filename = name.replace(/[^\p{L}\p{M}\p{N}._-]/gu, '-').slice(0, 100) || 'bill'
  return new File([pdf.output('arraybuffer')], filename + '.pdf', { type: 'application/pdf' })
}
