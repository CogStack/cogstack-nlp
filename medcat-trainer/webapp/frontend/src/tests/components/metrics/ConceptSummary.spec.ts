import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ConceptSummary from '@/components/metrics/ConceptSummary.vue'
import { fpOnlyItems, hierarchy, items as hierarchyItems } from './hierarchyFixtures'

const concepts = [
  {
    cui: 'C0001',
    concept_name: 'Low concept',
    concept_count: 8,
    variations: 2,
    value: ['low', 'low concept'],
    count_variations_ratio: 4,
    cui_f1: 0.2,
    cui_prec: 0.25,
    cui_rec: 0.2,
    tps: 1,
    fps: 3,
    fns: 4,
    tp_examples: [],
    fp_examples: [],
    fn_examples: []
  },
  {
    cui: 'C0002',
    concept_name: 'Strong concept',
    concept_count: 4,
    variations: 1,
    value: ['strong'],
    count_variations_ratio: 4,
    cui_f1: 1,
    cui_prec: 1,
    cui_rec: 1,
    tps: 4,
    fps: 0,
    fns: 0,
    tp_examples: [],
    fp_examples: [],
    fn_examples: []
  },
  {
    cui: 'C0003',
    concept_name: 'Mid concept',
    concept_count: 6,
    variations: 2,
    value: ['mid', 'middle'],
    count_variations_ratio: 3,
    cui_f1: 0.8,
    cui_prec: 0.8,
    cui_rec: 0.8,
    tps: 4,
    fps: 1,
    fns: 1,
    tp_examples: [],
    fp_examples: [],
    fn_examples: []
  }
]

const mountSummary = () => mount(ConceptSummary, {
  props: {
    items: concepts.map(concept => ({ ...concept, value: [...concept.value] })),
    docs2text: {}
  },
  global: {
    stubs: {
      'v-row': { template: '<div><slot /></div>' },
      'v-card': { template: '<section class="summary-card"><slot /></section>' },
      'v-card-title': { template: '<h3><slot /></h3>' },
      'v-card-text': { template: '<div><slot /></div>' },
      'v-tooltip': {
        template: '<span><slot name="activator" :props="{}" /><span class="tooltip-body"><slot /></span></span>'
      },
      'v-progress-linear': { template: '<div><slot /></div>' },
      'v-data-table': {
        props: ['items'],
        template: `
          <div>
            <div v-for="item in items" :key="item.cui" class="concept-row">
              <slot name="item.variation_values" :item="item" />
              <slot name="item.exclude" :item="item" />
            </div>
          </div>
        `
      },
      'font-awesome-icon': true,
      modal: true,
      'anno-result': true
    }
  }
})

const openPanel = async (wrapper: { get: (selector: string) => { trigger: (event: string) => Promise<void> } }) => {
  await wrapper.get('.sidebar-toggle').trigger('click')
}

describe('metrics ConceptSummary.vue', () => {
  it('recalculates scores when a low-performing concept is excluded and restored', async () => {
    const wrapper = mountSummary()
    await openPanel(wrapper)

    expect(Number((wrapper.get('#low-f1-threshold').element as HTMLInputElement).value)).toBe(0.7)
    expect(wrapper.text()).toContain('66.7%')
    expect(wrapper.text()).toContain('Exclude 1 low performer')
    expect(wrapper.text()).not.toContain('full set')

    await wrapper.get('[aria-label="Exclude Low concept"]').trigger('click')

    expect(wrapper.text()).toContain('90.0%')
    expect(wrapper.text()).toContain('+23.3 pts')
    expect(wrapper.text()).toContain('full set 66.7%')
    expect(wrapper.text()).toContain('1 concept excluded from these scores')
    expect(wrapper.text()).toContain('2 of 3 concepts in these scores')
    expect(wrapper.find('[aria-label="Exclude Low concept"]').exists()).toBe(false)

    await wrapper.get('[aria-label="Restore Low concept"]').trigger('click')

    expect(wrapper.text()).toContain('66.7%')
    expect(wrapper.text()).not.toContain('full set')
    expect(wrapper.text()).toContain('3 of 3 concepts in these scores')
  })

  it('excludes every concept under the F1 threshold and can restore them together', async () => {
    const wrapper = mountSummary()
    await openPanel(wrapper)

    await wrapper.get('#low-f1-threshold').setValue('0.9')
    await wrapper.get('.exclude-low-performers').trigger('click')

    expect(wrapper.text()).toContain('100.0%')
    expect(wrapper.text()).toContain('2 concepts excluded from these scores')
    expect(wrapper.text()).toContain('Low concept')
    expect(wrapper.text()).toContain('Mid concept')
    expect(wrapper.find('[aria-label="Exclude Strong concept"]').exists()).toBe(true)

    await wrapper.get('.excluded-tray button.btn-outline-primary').trigger('click')

    expect(wrapper.text()).toContain('3 of 3 concepts in these scores')
    expect(wrapper.text()).not.toContain('excluded from these scores')
  })

  it('keeps a long variation list on one line and shows the full set in the tooltip', () => {
    const many = Array.from({ length: 12 }, (_, index) => `variation term ${index} with extra words`)
    const wrapper = mount(ConceptSummary, {
      props: {
        items: [{
          ...concepts[0],
          value: many
        }],
        docs2text: {}
      },
      global: {
        stubs: {
          'v-row': { template: '<div><slot /></div>' },
          'v-card': { template: '<section class="summary-card"><slot /></section>' },
          'v-card-title': { template: '<h3><slot /></h3>' },
          'v-card-text': { template: '<div><slot /></div>' },
          'v-tooltip': {
            template: '<span><slot name="activator" :props="{}" /><span class="tooltip-body"><slot /></span></span>'
          },
          'v-progress-linear': { template: '<div><slot /></div>' },
          'v-data-table': {
            props: ['items'],
            template: `
              <div>
                <div v-for="item in items" :key="item.cui">
                  <slot name="item.variation_values" :item="item" />
                </div>
              </div>
            `
          },
          'font-awesome-icon': true,
          modal: true,
          'anno-result': true
        }
      }
    })

    const preview = wrapper.get('.variation-values').text()
    expect(preview).toBe('variation term 0 with extra…, variation term 1 with extra… +10')
    expect(preview).not.toContain('variation term 11')
    expect(wrapper.get('.tooltip-body').text()).toContain(many[11])
  })

  it('docks the grouping and exclusion controls in a side panel opened from the toolbar', async () => {
    const wrapper = mountSummary()
    const toggle = wrapper.get('.sidebar-toggle')
    const isOpen = () => wrapper.find('.sidebar').exists()

    expect(isOpen()).toBe(false)
    expect(wrapper.find('#low-f1-threshold').exists()).toBe(false)

    await toggle.trigger('click')
    expect(isOpen()).toBe(true)
    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(wrapper.get('.sidebar .title').text()).toBe('Report Settings')
    expect(wrapper.findAll('.sidebar .section-title').map(title => title.text())).toEqual(['Exclude', 'Concept Grouping'])
    expect(wrapper.get('.sidebar').text()).toContain('Low F1 below')
    expect(wrapper.find('.sidebar #low-f1-threshold').exists()).toBe(true)

    await wrapper.get('[aria-label="Close panel"]').trigger('click')
    expect(isOpen()).toBe(false)

    await toggle.trigger('click')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await wrapper.vm.$nextTick()
    expect(isOpen()).toBe(false)
    wrapper.unmount()
  })

  it('explains why grouping is unavailable for reports without a hierarchy', async () => {
    const wrapper = mountSummary()
    await openPanel(wrapper)
    expect(wrapper.text()).toContain('Regenerate this report to group concepts')
    expect(wrapper.find('[aria-label="Group Low concept"]').exists()).toBe(false)
  })

  it('groups concepts under a selected parent and rescores them', async () => {
    const wrapper = mount(ConceptSummary, {
      props: {
        items: hierarchyItems(),
        fpOnlyItems: fpOnlyItems(),
        hierarchy,
        docs2text: {}
      },
      global: {
        stubs: {
          'v-row': { template: '<div><slot /></div>' },
          'v-card': { template: '<section class="summary-card"><slot /></section>' },
          'v-card-title': { template: '<h3><slot /></h3>' },
          'v-card-text': { template: '<div><slot /></div>' },
          'v-tooltip': {
            template: '<span><slot name="activator" :props="{}" /><span class="tooltip-body"><slot /></span></span>'
          },
          'v-progress-linear': { template: '<div><slot /></div>' },
          'v-menu': {
            props: ['modelValue'],
            emits: ['update:modelValue'],
            template: `
              <div class="row-menu" :data-open="String(!!modelValue)">
                <slot name="activator" :props="{ onClick: () => $emit('update:modelValue', true) }" />
                <slot />
              </div>
            `
          },
          'v-data-table': {
            props: ['items'],
            template: `
              <div>
                <div v-for="item in items" :key="item.cui" class="concept-row">
                  <slot name="item.concept_name" :item="item" />
                  <slot name="item.group" :item="item" />
                </div>
              </div>
            `
          },
          'font-awesome-icon': true,
          modal: true,
          'anno-result': true
        }
      }
    })

    expect(wrapper.text()).toContain('73.0%')
    expect(wrapper.text()).not.toContain('ungrouped full set')

    const dmt2Menu = wrapper.findAll('.row-menu')
      .find(menu => menu.find('[aria-label="Group Diabetes mellitus type 2"]').exists())!
    await dmt2Menu.get('[aria-label="Group Diabetes mellitus type 2"]').trigger('click')
    expect(dmt2Menu.attributes('data-open')).toBe('true')
    expect(dmt2Menu.findAll('.tree-name').map(name => name.text()))
      .toEqual(['Clinical finding', 'Endocrine disorder', 'Diabetes mellitus', 'Diabetes mellitus type 2'])
    expect(dmt2Menu.text()).toContain('Show 1 parent concept with no name')
    await dmt2Menu.get('[aria-label="Group into Diabetes mellitus"]').setValue(true)
    expect(wrapper.findAll('.row-menu').map(menu => menu.attributes('data-open'))).not.toContain('true')

    expect(wrapper.findAll('.concept-row')).toHaveLength(2)
    expect(wrapper.text()).toContain('3 concepts')
    expect(wrapper.text()).toContain('Diabetes mellitus type 1 (predicted only)')
    expect(wrapper.text()).toContain('92.9%')
    expect(wrapper.text()).toContain('94.1%')
    expect(wrapper.text()).toContain('ungrouped full set 73.0%')
    expect(wrapper.text()).toContain('2 of 2 concepts in these scores')
    await openPanel(wrapper)
    expect(wrapper.get('.sidebar .group-chip').text()).toBe('Diabetes mellitus')
    expect(wrapper.get('.sidebar [aria-label="Group into Diabetes mellitus"]').element)
      .toHaveProperty('checked', true)
    expect(wrapper.get('.toolbar-summary').text()).toBe('Grouped into Diabetes mellitus')

    await wrapper.get('[aria-label="Ungroup Diabetes mellitus"]').trigger('click')

    expect(wrapper.findAll('.concept-row')).toHaveLength(3)
    expect(wrapper.text()).not.toContain('ungrouped full set')
    expect(wrapper.find('.group-chip').exists()).toBe(false)
  })

  it('shows an em dash when every concept is excluded', async () => {
    const wrapper = mountSummary()
    const vm = wrapper.vm as unknown as {
      excludeConcept: (item: { cui: string, concept_name: string }) => void
      includedItems: Array<{ cui: string, concept_name: string }>
    }

    vm.includedItems.forEach(item => vm.excludeConcept(item))
    await wrapper.vm.$nextTick()

    expect(wrapper.text()).toContain('0 of 3 concepts in these scores')
    expect(wrapper.text()).toContain('—')
  })
})
