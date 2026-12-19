import { arrayMove, SortableContext, rectSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { DndContext, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import type { Account } from '../../../shared/types.js';
import { AccountCard, type AccountCardHandlers } from './AccountCard.js';
import { AccountRow } from './AccountRow.js';
import { applyVisibleReorder } from '../dashboardData.js';

interface AccountGridProps {
  visible: Account[];
  selectedIds?: ReadonlySet<string>;
  allOrderedIds: string[];
  viewMode: 'grid' | 'list';
  faviconsEnabled: boolean;
  handlers: AccountCardHandlers;
  onReorder: (ids: string[]) => void;
}

function SortableCard({
  account,
  faviconsEnabled,
  handlers,
  selected,
}: {
  account: Account;
  faviconsEnabled: boolean;
  handlers: AccountCardHandlers;
  selected: boolean;
}) {
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: account.id,
  });
  // dnd-kit's drag attributes/listeners are typed for React's JSX runtime;
  // apply the pointer handler imperatively for Preact.
  const setDraggableRef = (node: HTMLDivElement | null): void => {
    setNodeRef(node);
    if (node === null) return;
    node.setAttribute('tabindex', '0');
    node.setAttribute('role', 'button');
    node.setAttribute('aria-roledescription', 'sortable');
    const onPointerDown = listeners?.onPointerDown as
      | ((event: PointerEvent) => void)
      | undefined;
    if (onPointerDown !== undefined) {
      node.addEventListener('pointerdown', onPointerDown as EventListener);
    }
  };
  return (
    <div
      ref={setDraggableRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.6 : 1,
      }}
      class="sortable-cell"
    >
      <AccountCard account={account} faviconsEnabled={faviconsEnabled} handlers={handlers} selected={selected} />
    </div>
  );
}

export function AccountGrid({
  visible,
  selectedIds,
  allOrderedIds,
  viewMode,
  faviconsEnabled,
  handlers,
  onReorder,
}: AccountGridProps) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const visibleIds = visible.map((a) => a.id);

  function onDragEnd(event: DragEndEvent): void {
    const { active, over } = event;
    if (over === null || active.id === over.id) return;
    const oldIndex = visibleIds.indexOf(String(active.id));
    const newIndex = visibleIds.indexOf(String(over.id));
    if (oldIndex < 0 || newIndex < 0) return;
    const reorderedVisible = arrayMove(visibleIds, oldIndex, newIndex);
    onReorder(applyVisibleReorder(allOrderedIds, reorderedVisible));
  }

  if (viewMode === 'list') {
    return (
      <div class="rows">
        {visible.map((account) => (
          <AccountRow
            key={account.id}
            account={account}
            faviconsEnabled={faviconsEnabled}
            onOpen={handlers.onOpen}
            onSettings={handlers.onSettings}
          />
        ))}
      </div>
    );
  }

  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <SortableContext items={visibleIds} strategy={rectSortingStrategy}>
        <div class="grid">
          {visible.map((account) => (
            <SortableCard
              key={account.id}
              account={account}
              faviconsEnabled={faviconsEnabled}
              handlers={handlers}
              selected={selectedIds?.has(account.id) ?? false}
            />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}
