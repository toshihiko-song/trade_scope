import { beforeEach, describe, expect, it } from 'vitest'

import { useWorkspace } from './store'

describe('workspace store', () => {
  beforeEach(() => useWorkspace.setState({ studies: [], sidePanel: 'watchlist', dockOpen: false }))

  it('adds, updates and removes studies', () => {
    const { addStudy } = useWorkspace.getState()
    addStudy(1, 'RSI')
    addStudy(2, 'MACD')
    const [rsi] = useWorkspace.getState().studies
    useWorkspace.getState().updateStudy(rsi.uid, { inputs: { length: 21 }, visible: false })
    expect(useWorkspace.getState().studies[0]).toMatchObject({ name: 'RSI', inputs: { length: 21 }, visible: false })
    useWorkspace.getState().removeStudy(rsi.uid)
    expect(useWorkspace.getState().studies.map((s) => s.name)).toEqual(['MACD'])
  })

  it('toggles the side panel and opens the editor dock', () => {
    useWorkspace.getState().toggleSidePanel('watchlist')
    expect(useWorkspace.getState().sidePanel).toBeNull()
    useWorkspace.getState().toggleSidePanel('alerts')
    expect(useWorkspace.getState().sidePanel).toBe('alerts')
    useWorkspace.getState().openEditor(7)
    expect(useWorkspace.getState()).toMatchObject({ dockOpen: true, dockTab: 'editor', editorScriptId: 7 })
  })

  it('snaps to a daily timeframe for PSE symbols', () => {
    useWorkspace.setState({ symbol: 'MEXC:BTC/USDT', timeframe: '1h' })
    useWorkspace.getState().setSymbol('PSE:JFC')
    expect(useWorkspace.getState().timeframe).toBe('1d')
    useWorkspace.getState().setSymbol('US:AAPL')
    expect(useWorkspace.getState().timeframe).toBe('1d')
  })
})
