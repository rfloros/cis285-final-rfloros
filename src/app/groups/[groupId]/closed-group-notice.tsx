'use client'

import { CloseGroupButton } from '@/components/close-group-button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { formatDate } from '@/lib/utils'
import { useLocale, useTranslations } from 'next-intl'
import { useCurrentGroup } from './current-group-context'

export const ClosedGroupNotice = () => {
  const { group } = useCurrentGroup()
  const t = useTranslations('ClosedGroupNotice')
  const locale = useLocale()

  if (!group?.closedAt) return null

  return (
    <Card className="mb-4 border-amber-600" data-testid="closed-group-notice">
      <CardHeader>
        <CardTitle className="text-amber-700">{t('title')}</CardTitle>
        <CardDescription>
          {t('description', {
            date: formatDate(group.closedAt, locale, { dateStyle: 'long' }),
          })}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <CloseGroupButton group={group} />
      </CardContent>
    </Card>
  )
}
