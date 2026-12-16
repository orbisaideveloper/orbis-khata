import { afterEach, expect, it, vi } from 'vitest'
import { createBillPdf } from './bill-pdf'
const mocks = vi.hoisted(() => ({ render: vi.fn(), addImage: vi.fn(), addPage: vi.fn(), text: vi.fn(), setTextColor: vi.fn(), setFontSize:vi.fn(), output: vi.fn(() => new ArrayBuffer(8)) }))
vi.mock('html2canvas', () => ({ default: mocks.render }))
vi.mock('jspdf', () => ({ jsPDF: class { addImage = mocks.addImage; addPage = mocks.addPage; text = mocks.text; setTextColor = mocks.setTextColor; setFontSize = mocks.setFontSize; output = mocks.output } }))
afterEach(() => { vi.clearAllMocks() })
it('rejects an absent preview instead of exporting a blank document', async () => {
  await expect(createBillPdf([], 'bill')).rejects.toThrow('BILL_PREVIEW_REQUIRED')
})
it('renders every paper page locally with its full proportions and a safe PDF filename', async () => {
  mocks.render.mockImplementation(async (_element: HTMLElement, options: { onclone: (document: Document, element: HTMLElement) => void }) => {
    options.onclone(document, document.createElement('article'))
    return { width: 1080, height: 1440, toDataURL: () => 'data:image/jpeg;base64,AA==' }
  })
  const file = await createBillPdf([document.createElement('article'), document.createElement('article')], 'দোকান/1')
  expect(file.name).toBe('দোকান-1.pdf'); expect(file.type).toBe('application/pdf')
  expect(mocks.text).not.toHaveBeenCalled()
  expect(mocks.addPage).toHaveBeenCalledOnce(); expect(mocks.addImage).toHaveBeenCalledTimes(2)
  expect(mocks.render).toHaveBeenCalledWith(expect.any(HTMLElement), expect.objectContaining({ allowTaint: false, logging: false, width: 720 }))
})

it('numbers each opt-in A4 outside the image area without scaling past the footer', async () => {
  mocks.render.mockImplementation(async () => ({ width:1080,height:1550,toDataURL:()=>'data:image/jpeg;base64,AA==' }))
  await createBillPdf(Array.from({length:5},()=>document.createElement('article')), 'Daily statement', true)
  expect(mocks.addPage).toHaveBeenCalledTimes(4)
  expect(mocks.text.mock.calls).toEqual(Array.from({length:5},(_,i)=>[`${i+1} / 5`,200,285,{align:'right'}]))
  for (const image of mocks.addImage.mock.calls) expect(image[3] + image[5]).toBeLessThanOrEqual(280.01)
})

it('keeps the numbered landscape image within the paper body and its footer outside', async () => {
  mocks.render.mockResolvedValue({ width: 1575, height: 1500, toDataURL: () => 'data:image/jpeg;base64,AA==' })
  await createBillPdf([document.createElement('article')], 'Lottery statement', true, 'landscape')
  expect(mocks.render).toHaveBeenCalledWith(expect.any(HTMLElement), expect.objectContaining({ width: 1050 }))
  expect(mocks.addImage.mock.calls[0][5]).toBeCloseTo(183)
  expect(mocks.text).toHaveBeenCalledExactlyOnceWith('1 / 1', 287, 198, { align: 'right' })
})
