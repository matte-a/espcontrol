import { state } from "../state/app_instance";
import { serializeGridOrder, gridSubdivision } from "../model";
import { placeSlotAt } from "../features/preview_grid";
import type { ApplicationLayoutState } from "./application_context";
import type { UiRuntimeState } from "./state";

export interface GridMigrationDependencies {
  readonly renderPreview: () => void;
  readonly renderButtonSettings: () => void;
  readonly postOrder: (value: string) => void;
}

export interface GridMigrationFeature {
  hasConfiguredGrid(): boolean;
  schedule(): void;
}

export function createGridMigrationFeature(
  runtime: UiRuntimeState,
  layout: ApplicationLayoutState,
  dependencies: GridMigrationDependencies,
): GridMigrationFeature {
  function hasConfiguredGrid(): boolean {
    for (let index = 0; index < state.grid.length; index++) {
      if ((state.grid[index] ?? 0) > 0) return true;
    }
    return false;
  }

  function schedule(): void {
    if (state.nativeConfigLoading || state.nativeTransferActive || state.nativeHasNestedPages || runtime.orderReceived || hasConfiguredGrid()) return;
    clearTimeout(runtime.migrationTimer as any);
    runtime.migrationTimer = setTimeout(() => {
      if (state.nativeConfigLoading || state.nativeTransferActive || state.nativeHasNestedPages || runtime.orderReceived || hasConfiguredGrid()) return;
      let position = 0;
      const divided = gridSubdivision();
      const isCellOrigin = (at: number) => at % layout.gridCols % divided === 0 && Math.floor(at / layout.gridCols) % divided === 0;
      for (let index = 0; index < layout.numSlots; index++) {
        while (position < layout.previewSlots && !isCellOrigin(position)) position++;
        if (state.buttons[index]?.entity && position < layout.previewSlots) {
          placeSlotAt(state.grid, index + 1, position, 1, layout.gridCols);
          position++;
        }
      }
      if (position > 0) {
        dependencies.renderPreview();
        dependencies.renderButtonSettings();
        dependencies.postOrder(serializeGridOrder(state.grid, state.sizes, layout.gridCols));
      }
    }, 2000);
  }

  return { hasConfiguredGrid, schedule };
}
