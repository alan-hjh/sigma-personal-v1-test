// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';
import { shallowMount } from '@vue/test-utils';
import { reactive, nextTick } from 'vue';
import type { DirEntry } from '@/types/dir-entry';
import type { FolderDisplayCustomization } from '@/types/user-settings';
import FileBrowserDisplayName from '../file-browser-display-name.vue';

const mocked = vi.hoisted(() => ({ records: [] as FolderDisplayCustomization[] }));
const settings = reactive({ navigator: { folderDisplayCustomizations: mocked.records } });
vi.mock('@/stores/storage/user-settings', () => ({
  useUserSettingsStore: () => ({ userSettings: settings }),
}));

describe('file browser displayed folder name', () => {
  it('updates visible alias/color and resets while preserving the real name and full path', async () => {
    const entry = {
      name: 'Original',
      path: 'C:/work/Original',
      is_dir: true,
    } as DirEntry;
    const wrapper = shallowMount(FileBrowserDisplayName, { props: { entry } });

    expect(wrapper.text()).toBe('Original');
    expect(wrapper.attributes('title')).toBe(entry.path);
    settings.navigator.folderDisplayCustomizations = [{
      path: entry.path,
      alias: '文档',
      color: '#2563eb',
    }];
    await nextTick();
    expect(wrapper.text()).toContain('文档');
    expect(wrapper.text()).toContain('Original');
    expect(wrapper.find('.folder-display-name__color').exists()).toBe(true);
    expect(wrapper.attributes('title')).toBe(entry.path);

    settings.navigator.folderDisplayCustomizations = [];
    await nextTick();
    expect(wrapper.text()).toBe('Original');
    expect(wrapper.find('.folder-display-name__color').exists()).toBe(false);
    expect(entry.name).toBe('Original');
    expect(entry.path).toBe('C:/work/Original');
    wrapper.unmount();
  });
});
