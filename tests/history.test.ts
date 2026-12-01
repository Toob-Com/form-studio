import { describe, expect, it } from 'vitest';
import {
  createHistoryState,
  pushHistoryState,
  redoHistoryState,
  resetHistoryState,
  undoHistoryState,
} from '../shared/history';

describe('history undo/redo state engine', () => {
  it('supports push, undo, redo, and clears future on branched edit', () => {
    let state = createHistoryState({ count: 0 });
    state = pushHistoryState(state, { count: 1 }, { timestamp: 100 });
    state = pushHistoryState(state, { count: 2 }, { timestamp: 200 });

    expect(state.present.count).toBe(2);
    expect(state.past).toHaveLength(2);

    state = undoHistoryState(state);
    expect(state.present.count).toBe(1);
    expect(state.future).toHaveLength(1);

    state = undoHistoryState(state);
    expect(state.present.count).toBe(0);
    expect(state.past).toHaveLength(0);
    expect(state.future).toHaveLength(2);

    // Undo at bottom is no-op
    expect(undoHistoryState(state)).toBe(state);

    // Redo moves forward
    state = redoHistoryState(state);
    expect(state.present.count).toBe(1);

    // New edit clears redo branch
    state = pushHistoryState(state, { count: 99 }, { timestamp: 300 });
    expect(state.present.count).toBe(99);
    expect(state.future).toHaveLength(0);
  });

  it('coalesces rapid edits sharing the same mergeKey within window', () => {
    let state = createHistoryState({ text: '' });
    state = pushHistoryState(state, { text: 'ส' }, { mergeKey: 'sub-1', timestamp: 1000 });
    state = pushHistoryState(state, { text: 'สวั' }, { mergeKey: 'sub-1', timestamp: 1200 });
    state = pushHistoryState(state, { text: 'สวัสดี' }, { mergeKey: 'sub-1', timestamp: 1400 });

    expect(state.present.text).toBe('สวัสดี');
    expect(state.past).toHaveLength(1);
    expect(state.past[0].text).toBe('');

    // Editing after window or with a different key creates a new undo step
    state = pushHistoryState(state, { text: 'สวัสดีครับ' }, { mergeKey: 'sub-1', timestamp: 3000 });
    expect(state.past).toHaveLength(2);

    state = undoHistoryState(state);
    expect(state.present.text).toBe('สวัสดี');
  });

  it('caps history length and resets cleanly', () => {
    let state = createHistoryState(0);
    for (let i = 1; i <= 10; i++) {
      state = pushHistoryState(state, i, { maxHistory: 5, timestamp: i * 1000 });
    }
    expect(state.past).toHaveLength(5);
    expect(state.past[0]).toBe(5);

    state = resetHistoryState(42);
    expect(state.present).toBe(42);
    expect(state.past).toHaveLength(0);
    expect(state.future).toHaveLength(0);
  });
});
