'use client'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { useToast } from '@/components/ui/use-toast'
import { Group } from '@/generated/prisma/browser'
import { useActiveUser } from '@/lib/hooks'
import { cn } from '@/lib/utils'
import { trpc } from '@/trpc/client'
import { Loader2, Lock, LockOpen } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

type Props = {
  group: Pick<Group, 'id' | 'closedAt'>
  className?: string
  /**
   * Show only the icon from the `md` breakpoint up (the label stays available
   * to screen readers and as a tooltip), so the button fits on the same row as
   * the group tabs.
   */
  iconOnlyFromMd?: boolean
}

/** Toggles a group between open and closed. Closing asks for confirmation. */
export function CloseGroupButton({
  group,
  className,
  iconOnlyFromMd = false,
}: Props) {
  const t = useTranslations('CloseGroupButton')
  const { toast } = useToast()
  const activeUserId = useActiveUser(group.id)
  const utils = trpc.useUtils()
  const closeMutation = trpc.groups.close.useMutation()
  const reopenMutation = trpc.groups.reopen.useMutation()
  const [isLoading, setIsLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const isClosed = !!group.closedAt
  const label = t(isClosed ? 'reopen' : 'close')
  const buttonClassName = cn(
    iconOnlyFromMd && 'md:w-10 md:px-0',
    'flex-shrink-0',
    className,
  )
  const labelClassName = iconOnlyFromMd ? 'md:sr-only' : undefined
  const iconClassName = cn('w-4 h-4 mr-2', iconOnlyFromMd && 'md:mr-0')

  const run = async () => {
    setIsLoading(true)
    try {
      const mutate = isClosed ? reopenMutation : closeMutation
      await mutate.mutateAsync({
        groupId: group.id,
        participantId: activeUserId ?? undefined,
      })
      await utils.groups.invalidate()
      setOpen(false)
    } catch {
      toast({
        title: t(isClosed ? 'ErrorToast.reopenTitle' : 'ErrorToast.closeTitle'),
        description: t('ErrorToast.description'),
        variant: 'destructive',
      })
    } finally {
      setIsLoading(false)
    }
  }

  if (isClosed) {
    return (
      <Button
        variant="outline"
        className={buttonClassName}
        onClick={run}
        disabled={isLoading}
        title={label}
        aria-label={label}
      >
        {isLoading ? (
          <Loader2 className={cn(iconClassName, 'animate-spin')} />
        ) : (
          <LockOpen className={iconClassName} />
        )}
        <span className={labelClassName}>{label}</span>
      </Button>
    )
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          className={buttonClassName}
          title={label}
          aria-label={label}
        >
          <Lock className={iconClassName} />
          <span className={labelClassName}>{label}</span>
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>{t('Dialog.title')}</DialogTitle>
        <DialogDescription>{t('Dialog.description')}</DialogDescription>
        <DialogFooter className="flex flex-col gap-2">
          <Button onClick={run} disabled={isLoading}>
            {isLoading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            {t('Dialog.confirm')}
          </Button>
          <DialogClose asChild>
            <Button variant="secondary">{t('Dialog.cancel')}</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
