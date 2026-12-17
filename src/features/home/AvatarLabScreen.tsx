import { AvatarLab } from '@/avatar'
import { PageHeader } from '@/components/PageHeader'

/** #/lab: the avatar puppet page, reachable from You -> Avatar lab. */
export function AvatarLabScreen() {
  return (
    <div>
      <PageHeader title="Avatar lab" subtitle="Drag the sliders to preview every body and mood" />
      <div className="px-4">
        <AvatarLab />
      </div>
    </div>
  )
}
