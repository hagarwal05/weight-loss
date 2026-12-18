import { Drawer, DrawerContent } from '@/components/ui/drawer'
import { closeSheet, useSheet, type SheetRequest } from '../sheets'
import { WeighInSheet } from '@/features/weight/WeighInSheet'
import { PhotoSheet } from '@/features/ai/PhotoSheet'
import { DescribeSheet } from '@/features/ai/DescribeSheet'
import { SearchSheet } from '@/features/diary/SearchSheet'
import { AvatarEditorSheet } from '@/features/home/AvatarEditorSheet'
import { DaySheet } from '@/features/calendar/DaySheet'

function SheetBody({ request }: { request: SheetRequest }) {
  switch (request.kind) {
    case 'weigh-in':
      return <WeighInSheet date={request.date} />
    case 'photo':
      return <PhotoSheet date={request.date} slot={request.slot} />
    case 'describe':
      return <DescribeSheet date={request.date} slot={request.slot} />
    case 'search':
      return <SearchSheet date={request.date} slot={request.slot} />
    case 'avatar-editor':
      return <AvatarEditorSheet tab={request.tab} />
    case 'day':
      return <DaySheet date={request.date} />
  }
}

/** The single app-wide bottom sheet. Open with openSheet(...) from anywhere (src/app/sheets.ts). */
export function SheetHost() {
  const request = useSheet()
  return (
    <Drawer open={request !== null} onOpenChange={(open) => { if (!open) closeSheet() }} showSwipeHandle>
      <DrawerContent className="text-base">
        {request ? <SheetBody key={JSON.stringify(request)} request={request} /> : null}
      </DrawerContent>
    </Drawer>
  )
}
