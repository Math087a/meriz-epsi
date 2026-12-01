import { describe, expect, it } from 'vitest'
import { buildXlsxBlob, XLSX_MIME } from './exportExcel'

describe('exportExcel', () => {
  it('produit une archive ZIP .xlsx valide avec les données encodées en XML', async () => {
    const blob = buildXlsxBlob('Dictionnaire', [
      ['Porteur', 'Propriété', 'Type SQL', 'Commentaire'],
      ['Client', 'nom_client', 'VARCHAR', 'Nom & prénom <obligatoire>'],
    ])

    expect(blob.type).toBe(XLSX_MIME)
    const buffer = await blob.arrayBuffer()
    const bytes = new Uint8Array(buffer)

    // Signature ZIP locale PK\x03\x04
    expect(bytes[0]).toBe(0x50)
    expect(bytes[1]).toBe(0x4b)
    expect(bytes[2]).toBe(0x03)
    expect(bytes[3]).toBe(0x04)

    const decoded = new TextDecoder().decode(bytes)
    expect(decoded).toContain('xl/worksheets/sheet1.xml')
    expect(decoded).toContain('xl/workbook.xml')
    expect(decoded).toContain('nom_client')
    expect(decoded).toContain('Nom &amp; prénom &lt;obligatoire&gt;')
  })
})
