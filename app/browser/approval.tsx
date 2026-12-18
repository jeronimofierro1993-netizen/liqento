import type { CheckedDeposit } from '../lib/orca-deposit'
export type ApprovalProps = {
  checked: CheckedDeposit | null
  locked: boolean
  lock: (value: boolean) => void
  close: () => void
}
// The public preview must never load a wallet adapter.
export function Approval(_props: ApprovalProps) {
  return <small className="preview-rule">Esta web permite simular. La firma en el navegador sigue deshabilitada.</small>
}
