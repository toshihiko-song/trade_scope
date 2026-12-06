import { RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/shared/ui/button'
import { Field, Input } from '@/shared/ui/input'
import { Dialog, DialogContent, DialogFooter } from '@/shared/ui/overlays'

import { useResetAccount } from './api'

export function ResetAccountButton({ initial, feeRate }: { initial: number; feeRate: number }) {
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState('')
  const [fee, setFee] = useState('')
  const reset = useResetAccount()
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        className="h-8 text-[12px]"
        onClick={() => {
          setAmount(String(initial))
          setFee(String(+(feeRate * 100).toFixed(4)))
          setOpen(true)
        }}
      >
        <RotateCcw className="size-3.5" /> Reset account
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title="Reset paper account"
          description="Deletes every open position, pending order and closed trade, then starts again with this balance."
          className="sm:w-[min(420px,calc(100vw-2rem))]"
        >
          <div className="grid gap-3 px-5 py-4 sm:grid-cols-2 sm:px-6 sm:py-5">
            <Field label="Starting balance">
              <Input type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <Field label="Fee per side (%)">
              <Input type="number" min={0} max={1} step="0.01" value={fee} onChange={(e) => setFee(e.target.value)} />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={reset.isPending || !(Number(amount) > 0) || fee === '' || !(Number(fee) >= 0)}
              onClick={() =>
                reset.mutate(
                  { initialBalance: Number(amount), feeRate: Number(fee) / 100 },
                  {
                    onSuccess: () => {
                      toast.success('Paper account reset')
                      setOpen(false)
                    },
                    onError: (e) => toast.error('Reset failed', { description: e.message }),
                  },
                )
              }
            >
              Reset
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
