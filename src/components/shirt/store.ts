'use client';
import { useSyncExternalStore } from 'react';
import { SITE_SHIRT } from '@/lib/garment';
import type { SitePrint } from './front-sheet';
import type { SheetSize } from './model';

export type ShirtArt = { front: string; back: string; frontSize: SheetSize; backSize: SheetSize };

/**
 * A place on the page where the shirt should be. The page only lays out an empty box; the one shared
 * 3D shirt fits itself into it, and glides from box to box as people scroll or change page.
 */
export type Slot = {
  el: HTMLElement;
  view: 'front' | 'back';
  colour: string;
  /** Approved artwork. Without it the shirt is a blank with `line` written on the back. */
  art?: ShirtArt;
  line?: string;
  /** Text on the ribbon that circles the shirt. */
  words?: string;
  /** Higher wins while several boxes are on the page. */
  priority: number;
  /** Extra turn in radians from dragging. */
  yaw: number;
  spin: number;
};

type Status = { wanted: boolean; off: boolean; live: boolean; resting: boolean };

const slots = new Map<string, Slot>();
const listeners = new Set<() => void>();
let backdrops = 0;
let pauses = 0;
let status: Status = { wanted: false, off: false, live: false, resting: false };
/** Set by the scene when it only draws on request, so changes can ask for a frame. */
let wake: (() => void) | null = null;
export const brand = { logo: null as string | null, company: 'Techsara', print: SITE_SHIRT as SitePrint, colours: [] as string[] };

function update(patch: Partial<Status> = {}) {
  const next = { ...status, ...patch, wanted: backdrops > 0 && pauses === 0 };
  if (next.wanted !== status.wanted || next.off !== status.off || next.live !== status.live || next.resting !== status.resting) {
    status = next;
    listeners.forEach((l) => l());
  }
}

export const stage = {
  slots,
  addBackdrop(logo: string | null, company: string, { colours, ...print }: SitePrint & { colours: string[] }) {
    Object.assign(brand, { logo, company, print, colours });
    backdrops++;
    update();
    wake?.();
    return () => {
      backdrops--;
      update();
    };
  },
  /** Another 3D view owns the page, so free the graphics card for it. */
  pause() {
    pauses++;
    update();
    return () => {
      pauses--;
      update();
    };
  },
  set(id: string, slot: Slot | null) {
    if (slot) slots.set(id, slot);
    else slots.delete(id);
    wake?.();
  },
  live: (live: boolean) => update({ live }),
  fail: () => update({ off: true, live: false }),
  /** While something blurs the scene, drawing it over and over only slows slower phones down. */
  rest: (resting: boolean) => update({ resting }),
  /** Resolves once the shirt is on screen, or it is clear that there will be none. */
  ready: () => new Promise<void>((resolve) => {
    const check = () => {
      if (!status.live && !status.off) return;
      listeners.delete(check);
      resolve();
    };
    listeners.add(check);
    check();
  }),
  onWake(fn: (() => void) | null) {
    wake = fn;
  },
  wake: () => wake?.(),
  /** The box that matters now: highest priority, then nearest to the middle of the screen. */
  pick(): [string, Slot, DOMRect] | null {
    let best: [string, Slot, DOMRect] | null = null;
    let score = Infinity;
    const middle = window.innerHeight / 2;
    for (const [id, slot] of slots) {
      const rect = slot.el.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const distance = Math.abs(rect.top + rect.height / 2 - middle) - slot.priority * 1e6;
      if (distance < score) {
        score = distance;
        best = [id, slot, rect];
      }
    }
    return best;
  },
};

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
const server: Status = { wanted: false, off: false, live: false, resting: false };
export const useStage = () => useSyncExternalStore(subscribe, () => status, () => server);
