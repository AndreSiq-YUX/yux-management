import { act } from 'react-dom/test-utils'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { platformService } from '@/services/platformService'
import type { ContractDetails } from '@/types/platform'
import { ContractFormModal } from './ContractFormModal'

vi.mock('@/services/platformService', () => ({
  platformService: { updateContract: vi.fn() },
}))

const contract: ContractDetails = {
  id: 'contract-1',
  clientId: 'client-1',
  packageId: 'package-1',
  name: 'Contrato comercial',
  status: 'active',
  startsAt: '2026-01-01',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  package: null,
  modules: [],
  crmMaxPipelineCount: 1,
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.clearAllMocks()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

async function renderEditor(value: ContractDetails) {
  await act(async () => {
    root.render(<ContractFormModal open contract={value} packages={[]} clients={[]} onSaved={vi.fn()} onClose={vi.fn()} />)
  })
}

describe('ContractFormModal CRM limit', () => {
  it('loads the contract limit and submits a valid change', async () => {
    vi.mocked(platformService.updateContract).mockResolvedValue({ ...contract, crmMaxPipelineCount: 4 })
    await renderEditor(contract)
    const input = container.querySelector<HTMLInputElement>('input[id$="-crm-max-pipelines"]')!
    expect(input.value).toBe('1')

    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '4')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click())

    expect(platformService.updateContract).toHaveBeenCalledWith(contract.id, expect.objectContaining({ crmMaxPipelineCount: 4 }))
  })

  it('leaves the limit out of unrelated updates and hides the field without a CRM instance', async () => {
    vi.mocked(platformService.updateContract).mockResolvedValue(contract)
    await renderEditor(contract)
    await act(async () => container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click())
    expect(vi.mocked(platformService.updateContract).mock.calls[0][1]).not.toHaveProperty('crmMaxPipelineCount')

    await renderEditor({ ...contract, crmMaxPipelineCount: undefined })
    expect(container.querySelector('input[id$="-crm-max-pipelines"]')).toBeNull()
  })
})
