// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { mount, flushPromises } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import WindowActions from '../window-actions.vue';

const { closeMock, hideMock, minimizeMock } = vi.hoisted(() => ({
  closeMock: vi.fn().mockResolvedValue(undefined),
  hideMock: vi.fn().mockResolvedValue(undefined),
  minimizeMock: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    close: closeMock,
    hide: hideMock,
    minimize: minimizeMock,
  }),
}));

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

vi.mock('@/utils/window-fullscreen', () => ({
  toggleMainWindowMaximized: vi.fn().mockResolvedValue(undefined),
}));

const Slot = defineComponent({
  setup(_, { slots }) {
    return () => h('div', slots.default?.());
  },
});

describe('personal main window close button', () => {
  it('requests normal native close rather than unconditionally hiding', async () => {
    const wrapper = mount(WindowActions, {
      global: {
        stubs: {
          Tooltip: Slot,
          TooltipTrigger: Slot,
          TooltipContent: Slot,
        },
      },
    });

    const closeButton = wrapper.get('button[aria-label="window.closeWindow"]');
    await closeButton.trigger('click');
    await flushPromises();

    expect(closeMock).toHaveBeenCalledOnce();
    expect(hideMock).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});
