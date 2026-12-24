// SPDX-License-Identifier: GPL-3.0-or-later
import { mount, flushPromises } from '@vue/test-utils';
import {
  beforeEach, describe, expect, it, vi,
} from 'vitest';
import type { DirEntry } from '@/types/dir-entry';
import FileBrowserDirectoryColumns from '../file-browser-directory-columns.vue';
const { read } = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('@/utils/virtual-locations', () => ({ resolveDirectoryContents: read }));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ locale: { value: 'en' } }) }));

function entry(name: string, path: string, is_dir = false): DirEntry {
  return {
    name,
    path,
    is_dir,
    is_file: !is_dir,
    is_hidden: false,
    is_symlink: false,
    size: 0,
    item_count: null,
    created_time: 0,
    modified_time: 0,
    accessed_time: 0,
    ext: null,
    mime: null,
  };
}

describe('file browser directory columns', () => {
  beforeEach(() => read.mockReset().mockResolvedValue({ entries: [entry('work', 'C:/work', true), entry('ancestor.txt', 'C:/ancestor.txt')] }));
  it('navigates to sibling directory, reveals file without opening, and toggles columns', async () => {
    const wrapper = mount(FileBrowserDirectoryColumns, {
      props: {
        currentPath: 'C:/work',
        contents: null,
        enabled: true,
      },
    });
    await flushPromises();
    expect(read).toHaveBeenCalledWith('C:/', expect.objectContaining({
      includeItemCounts: false,
    }), 15000);
    const buttons = wrapper.findAll('.directory-columns__entry');
    await buttons.find(button => button.text().includes('ancestor.txt'))!.trigger('click');
    expect(wrapper.emitted('reveal')).toEqual([['C:/', 'C:/ancestor.txt']]);
    await buttons.find(button => button.text().includes('work'))!.trigger('click');
    expect(wrapper.emitted('navigate')).toEqual([['C:/work']]);
    await wrapper.get('.directory-columns__toggle').trigger('click');
    expect(wrapper.emitted('update:enabled')).toEqual([[false]]);
    await wrapper.setProps({ enabled: false });
    expect(wrapper.find('.directory-columns__viewport').exists()).toBe(false);
    wrapper.unmount();
  });
});
