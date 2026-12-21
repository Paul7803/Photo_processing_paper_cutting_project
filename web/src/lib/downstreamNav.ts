/**
 * 下游应用与工作台之间的往返导航辅助。
 *
 * 用于「在展览墙 / 院墙 / 院中小人 / 纸雕灯中点击从 0 开始新建剪纸 → 创作完成后一键返回原场景选用」闭环。
 */

import { useShowcaseStore } from '../showcase/store/useShowcaseStore'
import { useProject, type WorkbenchReturnTarget } from '../store/useProject'
import type { SourceKind } from '../types/project'

export function jumpToCreateFromScratch(
  target: WorkbenchReturnTarget,
  preferredKind: SourceKind = 'scratch',
): void {
  const showcase = useShowcaseStore.getState()
  showcase.closeLampCreator()
  useProject.getState().startNewWork({
    kind: preferredKind,
    returnTarget: target,
  })
}

export function returnToDownstreamTarget(): void {
  const projectStore = useProject.getState()
  const target = projectStore.returnTarget
  if (!target) return

  const showcase = useShowcaseStore.getState()
  projectStore.setReturnTarget(null)
  projectStore.setStep('showcase')

  switch (target.kind) {
    case 'gallery':
      showcase.closeLampCreator()
      showcase.selectExhibition(null)
      showcase.setActiveZone('gallery')
      break
    case 'lamp':
      showcase.openLampCreator(target.editingLampId, target.lampKind)
      break
    case 'outdoor-panel':
      showcase.closeLampCreator()
      showcase.setActiveZone('door')
      showcase.setPendingGardenEditor({ kind: 'panel', index: target.panelIndex })
      break
    case 'outdoor-actor':
      showcase.closeLampCreator()
      showcase.setActiveZone('door')
      showcase.setPendingGardenEditor(
        target.actorId ? { kind: 'actor', id: target.actorId } : { kind: 'add' },
      )
      break
  }
}
