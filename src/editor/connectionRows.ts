/*
 * Copyright 2026 Julien Bombled
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { ConfigRegistry } from '../config/ConfigRegistry';
import { type DeviceLevel, type DeviceRelations, type DeviceRole, type Relation, type RelationKind, type RelationSystem, deviceRelations } from '../core/DeviceRelations';
import { channelOfButtonAction } from '../core/coreConstants';
import { isClassicCc1Level, usesCcRules } from '../core/epoxy/ccRules';
import type { TileDefinition } from '../core/types';
import { EDITOR_CONNECTIONS_MAX_ROWS } from '../ui/uiConstants';
import { holdsShotLauncher, holdsShotTrigger } from './editorLauncherLinks';
import { signalTileHoldsEnd } from './editorSignalLinks';
import type { ToolMessage } from './editorTools';
import { gateHasPorts, gateKindOfTile, wirePortRoles } from './signalPortRoles';
import type { SignalPortSide, WirePortRoles } from './signalPortRoles';
import type { LinkEnd, LinkSystem } from './mapEdits';

/**
 * The view model of the Connections section: what a cell controls and is controlled by, as rows the editor
 * draws, with the notes that spell out the engine's fallbacks and the state of the Link button. Pure: it reads
 * deviceRelations() and names things by locale key, the editor translates them.
 */

const KEY_PREFIX = 'editor.connections.';
export const CONNECTIONS_KEYS = {
  cell: `${KEY_PREFIX}cell`,
  cellHidden: `${KEY_PREFIX}cell_hidden`,
  noDevice: `${KEY_PREFIX}no_device`,
  noneControls: `${KEY_PREFIX}none_controls`,
  noneControlled: `${KEY_PREFIX}none_controlled`,
  epoxyOnly: `${KEY_PREFIX}epoxy_only`,
  fallbackTrapButton: `${KEY_PREFIX}fallback.trap_button`,
  fallbackTrapUnlinked: `${KEY_PREFIX}fallback.trap_unlinked`,
  fallbackTrapUnlinkedClassic: `${KEY_PREFIX}fallback.trap_unlinked_classic`,
  fallbackTrapSealed: `${KEY_PREFIX}fallback.trap_sealed`,
  fallbackTrapLinked: `${KEY_PREFIX}fallback.trap_linked`,
  fallbackCloneAny: `${KEY_PREFIX}fallback.clone_any`,
  fallbackCloneNone: `${KEY_PREFIX}fallback.clone_none`,
  fallbackCloneNoneClassic: `${KEY_PREFIX}fallback.clone_none_classic`,
  fallbackShotUnlinked: `${KEY_PREFIX}fallback.shot_unlinked`,
  fallbackLaserEmitter: `${KEY_PREFIX}fallback.laser_emitter`,
  signalFiresLauncher: `${KEY_PREFIX}fallback.signal_fires_launcher`,
  signalFiresCloner: `${KEY_PREFIX}fallback.signal_fires_cloner`,
  signalFlips: `${KEY_PREFIX}fallback.signal_flips`,
  signalPowers: `${KEY_PREFIX}fallback.signal_powers`,
  needsPlate: `${KEY_PREFIX}needs.plate.label`,
  needsHoldDoor: `${KEY_PREFIX}needs.hold_door.label`,
  needsToggleButton: `${KEY_PREFIX}needs.toggle_button.label`,
  needsToggleWall: `${KEY_PREFIX}needs.toggle_wall.label`,
  needsTeleporterPlain: `${KEY_PREFIX}needs.teleporter_plain.label`,
  needsTeleporterColour: `${KEY_PREFIX}needs.teleporter_colour.label`,
  needsRelayPad: `${KEY_PREFIX}needs.relay_pad.label`,
  needsLaserReceiver: `${KEY_PREFIX}needs.laser_receiver.label`,
  needsLaserGate: `${KEY_PREFIX}needs.laser_gate.label`,
  needsPuppetControl: `${KEY_PREFIX}needs.puppet_control.label`,
  needsPuppet: `${KEY_PREFIX}needs.puppet.label`,
  needsFlameButton: `${KEY_PREFIX}needs.flame_button.label`,
  needsFlameJet: `${KEY_PREFIX}needs.flame_jet.label`,
  ignored: `${KEY_PREFIX}ignored`
} as const;

/** Name of the param of a note that holds a colour or group id, translated by connectionNoteText. */
export const NOTE_COLOUR_PARAM = 'colour';

/** Channel of the plain toggle button and walls. */
const GREEN_CHANNEL = 'green';

/** Locale key of the name of each device role (literal keys, so the locale checks see them). */
export const ROLE_NAME_KEYS: Readonly<Record<DeviceRole, string>> = {
  trap_button: 'editor.connections.role.trap_button.label',
  trap: 'editor.connections.role.trap.label',
  clone_button: 'editor.connections.role.clone_button.label',
  clone_machine: 'editor.connections.role.clone_machine.label',
  shot_trigger: 'editor.connections.role.shot_trigger.label',
  shot_launcher: 'editor.connections.role.shot_launcher.label',
  pressure_plate: 'editor.connections.role.pressure_plate.label',
  hold_door: 'editor.connections.role.hold_door.label',
  toggle_button: 'editor.connections.role.toggle_button.label',
  toggle_wall: 'editor.connections.role.toggle_wall.label',
  teleporter: 'editor.connections.role.teleporter.label',
  tank_button: 'editor.connections.role.tank_button.label',
  tank: 'editor.connections.role.tank.label',
  flame_button: 'editor.connections.role.flame_button.label',
  flame_jet: 'editor.connections.role.flame_jet.label',
  swap_button: 'editor.connections.role.swap_button.label',
  puppet_control: 'editor.connections.role.puppet_control.label',
  puppet: 'editor.connections.role.puppet.label',
  laser_emitter: 'editor.connections.role.laser_emitter.label',
  laser_receiver: 'editor.connections.role.laser_receiver.label',
  laser_gate: 'editor.connections.role.laser_gate.label',
  signal_source: 'editor.connections.role.signal_source.label',
  signal_gate: 'editor.connections.role.signal_gate.label'
};

/** Locale key of the name of each mechanism. */
export const SYSTEM_NAME_KEYS: Readonly<Record<RelationSystem, string>> = {
  trap: 'editor.connections.system.trap.label',
  clone: 'editor.connections.system.clone.label',
  shot: 'editor.connections.system.shot.label',
  signal: 'editor.connections.system.signal.label',
  plate: 'editor.connections.system.plate.label',
  toggle: 'editor.connections.system.toggle.label',
  teleport: 'editor.connections.system.teleport.label',
  laser: 'editor.connections.system.laser.label',
  tank: 'editor.connections.system.tank.label',
  flame: 'editor.connections.system.flame.label',
  swap: 'editor.connections.system.swap.label',
  puppet: 'editor.connections.system.puppet.label'
};

/** The mechanisms only CC3D levels have; the other CC3D devices reuse the Epoxy names above. */
export type Cc3dOnlySystem = 'template' | 'hold' | 'golem';

/** A mechanism a row can belong to: an Epoxy one, or one of the CC3D-only ones. */
export type ConnectionSystem = RelationSystem | Cc3dOnlySystem;

/** Locale key of the name of each CC3D-only mechanism (literal keys, so the locale checks see them). */
export const CC3D_SYSTEM_NAME_KEYS: Readonly<Record<Cc3dOnlySystem, string>> = {
  template: 'editor.connections.system.template.label',
  hold: 'editor.connections.system.hold.label',
  golem: 'editor.connections.system.golem.label'
};

/** Locale key of the name a CC3D row gives each mechanism, so a CC3D row never reads as an Epoxy device. */
export const CC3D_ROW_SYSTEM_NAME_KEYS: Readonly<Partial<Record<ConnectionSystem, string>>> = {
  trap: 'editor.connections.system.cc3d.trap.label',
  teleport: 'editor.connections.system.cc3d.teleport.label',
  clone: 'editor.connections.system.cc3d.clone.label',
  laser: 'editor.connections.system.cc3d.laser.label',
  toggle: 'editor.connections.system.cc3d.toggle.label',
  ...CC3D_SYSTEM_NAME_KEYS
};

/** Locale key of the name of a mechanism, Epoxy or CC3D-only. */
export function systemNameKey(system: ConnectionSystem): string {
  return system in CC3D_SYSTEM_NAME_KEYS ? CC3D_SYSTEM_NAME_KEYS[system as Cc3dOnlySystem] : SYSTEM_NAME_KEYS[system as RelationSystem];
}

/** Locale key of how a relation is wired; a fallback edge reads as "no link". */
export const KIND_NAME_KEYS: Readonly<Record<RelationKind | 'fallback', string>> = {
  link: 'editor.connections.kind.link',
  colour: 'editor.connections.kind.colour',
  level: 'editor.connections.kind.level',
  fallback: 'editor.connections.kind.fallback'
};

/** Locale key of the colours and groups a relation can name; any other id is shown as it is. */
export const CHANNEL_NAME_KEYS: Readonly<Record<string, string>> = {
  red: 'editor.connections.channel.red',
  green: 'editor.connections.channel.green',
  blue: 'editor.connections.channel.blue',
  yellow: 'editor.connections.channel.yellow',
  relay: 'editor.connections.channel.relay',
  pocket: 'editor.connections.channel.pocket',
  swap_radius: 'editor.connections.channel.swap_radius'
};

export interface ConnectionPoint {
  x: number;
  y: number;
}

/** The link an Unlink button removes: the button cell and the target cell of one explicit link. */
export interface ConnectionUnlink {
  system: 'trap' | 'clone' | 'shot' | 'signal';
  button: ConnectionPoint;
  target: ConnectionPoint;
}

/** The port swap a row offers: the gate cell and which side of it the swap turns. */
export interface ConnectionSwap {
  cell: ConnectionPoint;
  side: SignalPortSide;
}

export interface ConnectionRow {
  x: number;
  y: number;
  kind: RelationKind;
  system: ConnectionSystem;
  /** Locale key of the mechanism's name when it is not the Epoxy one (CC3D rows); absent: the name of `system`. */
  systemNameKey?: string;
  channel?: string;
  /** True for the engine's fallbacks (an unlinked trap or red button): the row reads as "no link". */
  fallback: boolean;
  /** The other cell's device name, else its item or tile name. */
  name: ToolMessage;
  unlink: ConnectionUnlink | null;
  /** Present (true) on a trap or clone link the game ignores on a classic CC1 level (a button works only its first valid link). */
  ignored?: true;
  /** Signal wires into or out of a data latch or a counter: the role each end of the wire plays (data, clock, count up...). */
  ports?: WirePortRoles;
  /** Signal wires into or out of a data latch or a counter: the swaps the row offers, one per gate end of the wire. */
  swaps?: ConnectionSwap[];
}

export interface ConnectionList {
  rows: ConnectionRow[];
  /** Colour and level-wide rows left out of the list by the per-mechanism cap. */
  more: number;
  /** What the list says when it has no row; null when it has rows. */
  empty: ToolMessage | null;
}

/** The link session the Link button starts from this cell: its system and which end the cell is. */
export type ConnectionLink =
  | {
      type: 'start';
      system: LinkSystem;
      end: LinkEnd;
      /** True when the device sits hidden under another tile: a trap or clone device must be in plain view to be linked. */
      blocked: boolean;
    }
  | null;

/** The line above the lists: the cell and what it is (null name: it holds no mechanism). */
export interface ConnectionCaption {
  key: string;
  x: number;
  y: number;
  name: ToolMessage | null;
}

export interface ConnectionView {
  caption: ConnectionCaption | null;
  controls: ConnectionList | null;
  controlledBy: ConnectionList | null;
  note: ToolMessage | null;
  link: ConnectionLink;
  /** Second Link button of a shot launcher or clone machine in plain view: starts a signal session on its signal input. Absent elsewhere. */
  signalLink?: ConnectionLink;
}

/** The roles that take part in an explicit link, by system and end. */
const LINK_OF_ROLE: Partial<Record<DeviceRole, { system: LinkSystem; end: LinkEnd }>> = {
  trap_button: { system: 'trap', end: 'button' },
  trap: { system: 'trap', end: 'target' },
  clone_button: { system: 'clone', end: 'button' },
  clone_machine: { system: 'clone', end: 'target' },
  shot_trigger: { system: 'shot', end: 'button' },
  shot_launcher: { system: 'shot', end: 'target' }
};

/** The link role a terrain tile plays in the trap and clone systems, read from its flags; shot devices do not exist under Lynx rules. */
function trapCloneLinkOf(tileId: string | undefined): { system: LinkSystem; end: LinkEnd } | null {
  if (tileId === undefined || !ConfigRegistry.isTerrainTile(tileId)) return null;
  const tile = ConfigRegistry.getTile(tileId);
  if (tile.buttonAction === 'hold_trap') return { system: 'trap', end: 'button' };
  if (tile.buttonAction === 'trigger_cloner') return { system: 'clone', end: 'button' };
  if (tile.isTrap) return { system: 'trap', end: 'target' };
  if (tile.isCloneMachine) return { system: 'clone', end: 'target' };
  return null;
}

/**
 * The Link button of a cell of a Lynx level, which the device queries do not cover: a trap, a clone machine or their
 * buttons on the top tile, or hidden under it (blocked, as the trap and clone systems read the top tile only).
 */
function lynxLinkOf(level: DeviceLevel, x: number, y: number): ConnectionLink {
  const top = trapCloneLinkOf(level.terrain[y]?.[x]);
  if (top) return { type: 'start', ...top, blocked: false };
  const hidden = trapCloneLinkOf((level.underlays ?? []).find((u) => u.x === x && u.y === y)?.terrain);
  return hidden ? { type: 'start', ...hidden, blocked: true } : null;
}

/** The Link button of a cell of an Epoxy level: set for every device that takes part in an explicit link (none for CC3D). */
function linkOf(role: DeviceRole | null, facetSource: string | undefined, ruleset: DeviceLevel['ruleset']): ConnectionLink {
  const link = role === null ? undefined : LINK_OF_ROLE[role];
  if (!link || ruleset === 'cc3d') return null;
  return { type: 'start', system: link.system, end: link.end, blocked: link.system !== 'shot' && facetSource !== 'top' };
}

/**
 * The Link button for a shot trigger or launcher hidden under a top tile that plays another role: the engine works
 * a shot device on top or hidden, so it can be linked from the cell although the top role has no link of its own.
 */
function hiddenShotLinkOf(level: DeviceLevel, x: number, y: number): ConnectionLink {
  if (level.ruleset === 'cc3d') return null;
  if (holdsShotTrigger(level, x, y)) return { type: 'start', system: 'shot', end: 'button', blocked: false };
  if (holdsShotLauncher(level, x, y)) return { type: 'start', system: 'shot', end: 'target', blocked: false };
  return null;
}

/** The signal end a terrain tile plays, read from its flags: an output (source or gate, started first) or an input (hold door). */
function signalLinkOf(tileId: string | undefined): { system: LinkSystem; end: LinkEnd } | null {
  if (tileId === undefined || !ConfigRegistry.isTerrainTile(tileId)) return null;
  const tile = ConfigRegistry.getTile(tileId);
  if (signalTileHoldsEnd(tile, 'output')) return { system: 'signal', end: 'button' };
  if (signalTileHoldsEnd(tile, 'input')) return { system: 'signal', end: 'target' };
  return null;
}

/** The Link button of a signal device: on the top tile, or hidden under it (blocked, the signal system reads the top tile only). */
function signalButtonOf(level: DeviceLevel, x: number, y: number): ConnectionLink {
  if (level.ruleset === 'cc3d') return null;
  const top = signalLinkOf(level.terrain[y]?.[x]);
  if (top) return { type: 'start', ...top, blocked: false };
  const hidden = signalLinkOf((level.underlays ?? []).find((u) => u.x === x && u.y === y)?.terrain);
  return hidden ? { type: 'start', ...hidden, blocked: true } : null;
}

/**
 * The second Link button of a device that reads as a shot launcher or a clone machine first: its signal input, which a
 * wire can end on. Only for a device in plain view whose own Link button starts a shot or clone session.
 */
function signalInputLinkOf(level: DeviceLevel, link: ConnectionLink, x: number, y: number): ConnectionLink {
  if (level.ruleset === 'cc3d' || link?.type !== 'start' || link.end !== 'target' || (link.system !== 'shot' && link.system !== 'clone')) return null;
  if (!signalTileHoldsEnd(ConfigRegistry.getTile(level.terrain[y]?.[x] ?? ''), 'input')) return null;
  return { type: 'start', system: 'signal', end: 'target', blocked: false };
}

const EMPTY_VIEW: ConnectionView = { caption: null, controls: null, controlledBy: null, note: null, link: null };

/** The name of a cell for the caption and the rows when it holds no device: its item, else its top tile. */
function plainName(level: DeviceLevel, x: number, y: number): ToolMessage {
  const item = level.items[y]?.[x];
  if (item) return { key: ConfigRegistry.getTile(item).i18nKey };
  return { key: ConfigRegistry.getTile(level.terrain[y]?.[x] ?? '').i18nKey };
}

function nameOf(level: DeviceLevel, role: DeviceRole | null, x: number, y: number): ToolMessage {
  return role === null ? plainName(level, x, y) : { key: ROLE_NAME_KEYS[role] };
}

/** The name of a cell for a status line: its device role, else its item, else its top tile. */
export function connectionCellName(level: DeviceLevel, x: number, y: number): ToolMessage {
  return nameOf(level, deviceRelations(level, x, y).role, x, y);
}

/** Keeps the first EDITOR_CONNECTIONS_MAX_ROWS colour and level-wide relations of each mechanism; links are never cut. */
function capRelations(relations: readonly Relation[]): { kept: Relation[]; more: number } {
  const perSystem = new Map<RelationSystem, number>();
  const kept: Relation[] = [];
  let more = 0;
  for (const r of relations) {
    if (r.kind === 'link') {
      kept.push(r);
      continue;
    }
    const seen = perSystem.get(r.system) ?? 0;
    if (seen >= EDITOR_CONNECTIONS_MAX_ROWS) {
      more++;
      continue;
    }
    perSystem.set(r.system, seen + 1);
    kept.push(r);
  }
  return { kept, more };
}

function unlinkOf(
  relation: Relation,
  subject: ConnectionPoint,
  direction: 'controls' | 'controlledBy'
): ConnectionUnlink | null {
  if (relation.kind !== 'link') return null;
  if (relation.system !== 'trap' && relation.system !== 'clone' && relation.system !== 'shot' && relation.system !== 'signal') return null;
  const other = { x: relation.x, y: relation.y };
  return direction === 'controls'
    ? { system: relation.system, button: subject, target: other }
    : { system: relation.system, button: other, target: subject };
}

/** The terrain tile on top of a cell, the only one a signal gate is read from. */
function topTileOf(level: DeviceLevel, cell: ConnectionPoint): string | undefined {
  return level.terrain[cell.y]?.[cell.x];
}

/** The roles and swaps of a signal wire row when one of its ends is a data latch or a counter; nothing otherwise. */
function portDetailsOf(
  level: DeviceLevel,
  relation: Relation,
  subject: ConnectionPoint,
  direction: 'controls' | 'controlledBy'
): Pick<ConnectionRow, 'ports' | 'swaps'> {
  if (relation.kind !== 'link' || relation.system !== 'signal') return {};
  const other = { x: relation.x, y: relation.y };
  const from = direction === 'controls' ? subject : other;
  const to = direction === 'controls' ? other : subject;
  const fromKind = gateKindOfTile(topTileOf(level, from));
  const toKind = gateKindOfTile(topTileOf(level, to));
  const ports = wirePortRoles(relation.port, fromKind, toKind);
  if (ports.in === undefined && ports.out === undefined) return {};
  const swaps: ConnectionSwap[] = [];
  if (gateHasPorts(toKind, 'input')) swaps.push({ cell: to, side: 'input' });
  if (gateHasPorts(fromKind, 'output')) swaps.push({ cell: from, side: 'output' });
  return { ports, swaps };
}

function listOf(
  level: DeviceLevel,
  relations: readonly Relation[],
  subject: ConnectionPoint,
  direction: 'controls' | 'controlledBy',
  emptyKey: string
): ConnectionList {
  // The gray button swaps what lies on its own cell too: that relation to itself says nothing.
  const others = relations.filter((r) => !(r.system === 'swap' && r.x === subject.x && r.y === subject.y));
  const { kept, more } = capRelations(others);
  const rows: ConnectionRow[] = kept.map((r) => ({
    x: r.x,
    y: r.y,
    kind: r.kind,
    system: r.system,
    ...(r.channel !== undefined ? { channel: r.channel } : {}),
    fallback: r.fallback === true,
    name: nameOf(level, deviceRelations(level, r.x, r.y).role, r.x, r.y),
    unlink: unlinkOf(r, subject, direction),
    ...(r.ignored ? { ignored: true as const } : {}),
    ...portDetailsOf(level, r, subject, direction)
  }));
  return { rows, more, empty: rows.length === 0 && more === 0 ? { key: emptyKey } : null };
}

function hasLink(relations: readonly Relation[], system: RelationSystem): boolean {
  return relations.some((r) => r.kind === 'link' && r.system === system && r.ignored !== true);
}

function hasFallback(relations: readonly Relation[], system: RelationSystem): boolean {
  return relations.some((r) => r.fallback === true && r.system === system);
}

/** The terrain tile that gives the cell its role (top or hidden), or null when an entity or nothing does. */
function roleTileOf(rel: DeviceRelations): TileDefinition | null {
  const facet = rel.facet;
  if (!facet || facet.source === 'entity' || !ConfigRegistry.isTerrainTile(facet.id)) return null;
  return ConfigRegistry.getTile(facet.id);
}

/** A "needs" note carrying the colour or group id it is about (translated when the note is written out). */
function needsNote(key: string, colour: string | undefined): ToolMessage {
  return { key, ...(colour !== undefined ? { params: { [NOTE_COLOUR_PARAM]: colour } } : {}) };
}

/**
 * What a device still needs to do anything, read from the emptiness of its relations (a relation exists exactly when
 * a partner of the same colour or kind is on the level) and the engine's rules; null when it has a partner, or
 * when the role has no partner to wait for.
 */
function needsNoteFor(role: DeviceRole | null, rel: DeviceRelations, tile: TileDefinition | null): ToolMessage | null {
  switch (role) {
    case 'pressure_plate':
      return rel.controls.length === 0 ? needsNote(CONNECTIONS_KEYS.needsPlate, tile?.plateColor) : null;
    case 'hold_door':
      return rel.controlledBy.length === 0 ? needsNote(CONNECTIONS_KEYS.needsHoldDoor, tile?.holdDoorColor) : null;
    case 'toggle_button':
      return rel.controls.length === 0
        ? needsNote(CONNECTIONS_KEYS.needsToggleButton, tile?.buttonAction === 'toggle_walls' ? GREEN_CHANNEL : channelOfButtonAction(tile?.buttonAction))
        : null;
    case 'toggle_wall':
      return rel.controlledBy.length === 0
        ? needsNote(CONNECTIONS_KEYS.needsToggleWall, tile?.togglesTo !== undefined ? GREEN_CHANNEL : tile?.toggleChannel)
        : null;
    case 'teleporter':
      // A pad meant to be paired with one the player sets down needs no partner on the map.
      if (rel.controls.length > 0 || tile?.portableTeleporter === true) return null;
      return tile?.teleportGroup === undefined
        ? { key: CONNECTIONS_KEYS.needsTeleporterPlain }
        : needsNote(CONNECTIONS_KEYS.needsTeleporterColour, tile.teleportGroup);
    case 'laser_receiver':
      return rel.controls.length === 0 ? needsNote(CONNECTIONS_KEYS.needsLaserReceiver, tile?.laserReceiverGroup) : null;
    case 'laser_gate':
      return rel.controlledBy.length === 0 ? needsNote(CONNECTIONS_KEYS.needsLaserGate, tile?.laserGateGroup) : null;
    case 'puppet_control':
      return rel.controls.length === 0 ? { key: CONNECTIONS_KEYS.needsPuppetControl } : null;
    case 'puppet':
      return rel.controlledBy.length === 0 ? { key: CONNECTIONS_KEYS.needsPuppet } : null;
    case 'flame_button':
      return rel.controls.length === 0 ? { key: CONNECTIONS_KEYS.needsFlameButton } : null;
    case 'flame_jet':
      return rel.controlledBy.length === 0 ? { key: CONNECTIONS_KEYS.needsFlameJet } : null;
    default:
      return null;
  }
}

/** Writes a note out: its colour param (a colour or group id) becomes the colour's name, any other id stays as it is. */
export function connectionNoteText(note: ToolMessage, translate: (key: string, params?: Record<string, string | number>) => string): string {
  const colour = note.params?.[NOTE_COLOUR_PARAM];
  if (typeof colour !== 'string') return translate(note.key, note.params);
  const name = CHANNEL_NAME_KEYS[colour] ? translate(CHANNEL_NAME_KEYS[colour]) : colour;
  return translate(note.key, { ...note.params, [NOTE_COLOUR_PARAM]: name });
}

/** The sentence that spells out the engine's fallback or what the device still needs, or null when there is none to say. */
function noteFor(role: DeviceRole | null, rel: DeviceRelations, tile: TileDefinition | null, classicTraps: boolean, classicClones: boolean): ToolMessage | null {
  switch (role) {
    case 'trap_button':
      return hasFallback(rel.controls, 'trap') ? { key: CONNECTIONS_KEYS.fallbackTrapButton } : null;
    case 'trap':
      if (tile?.sealedTrap === true) return { key: CONNECTIONS_KEYS.fallbackTrapSealed };
      if (hasLink(rel.controlledBy, 'trap')) return { key: CONNECTIONS_KEYS.fallbackTrapLinked };
      // A classic CC import has no unlinked-trap fallback: an unlinked trap stays shut.
      return { key: classicTraps ? CONNECTIONS_KEYS.fallbackTrapUnlinkedClassic : CONNECTIONS_KEYS.fallbackTrapUnlinked };
    case 'clone_button':
      if (hasLink(rel.controls, 'clone')) return null;
      if (hasFallback(rel.controls, 'clone')) return { key: CONNECTIONS_KEYS.fallbackCloneAny };
      return { key: classicClones ? CONNECTIONS_KEYS.fallbackCloneNoneClassic : CONNECTIONS_KEYS.fallbackCloneNone };
    case 'shot_trigger':
      return hasLink(rel.controls, 'shot') ? null : { key: CONNECTIONS_KEYS.fallbackShotUnlinked };
    case 'laser_emitter':
      return { key: CONNECTIONS_KEYS.fallbackLaserEmitter };
    // A signal wired into a launcher or a clone machine fires it once each time the signal starts; trigger links keep their own notes.
    case 'shot_launcher':
      return hasLink(rel.controlledBy, 'signal') ? { key: CONNECTIONS_KEYS.signalFiresLauncher } : null;
    case 'clone_machine':
      return hasLink(rel.controlledBy, 'signal') ? { key: CONNECTIONS_KEYS.signalFiresCloner } : null;
    // A relay pad needs a partner pad to lead anywhere; a signal wired into it lights it while the signal is on.
    case 'teleporter':
      if (tile?.relayPad === undefined) return needsNoteFor(role, rel, tile);
      if (rel.controls.length === 0) return { key: CONNECTIONS_KEYS.needsRelayPad };
      return hasLink(rel.controlledBy, 'signal') ? { key: CONNECTIONS_KEYS.signalPowers } : null;
    // A signal wired into a toggle wall or a rail switch flips that one cell on each rising edge; the wire is a controller, so no "needs" note.
    case 'toggle_wall':
      return tile?.togglesTo !== undefined && hasLink(rel.controlledBy, 'signal') ? { key: CONNECTIONS_KEYS.signalFlips } : needsNoteFor(role, rel, tile);
    default:
      return needsNoteFor(role, rel, tile);
  }
}

/**
 * What the Connections section shows for the cell: its caption, the two lists, the fallback note and the Link
 * button state. A Lynx level lists nothing (its note says where its links are shown); a cell outside the grid
 * has no view.
 */
export function connectionRows(level: DeviceLevel, x: number, y: number): ConnectionView {
  if (y < 0 || y >= level.terrain.length || x < 0 || x >= (level.terrain[y]?.length ?? 0)) return EMPTY_VIEW;
  if (level.ruleset === 'lynx') return { ...EMPTY_VIEW, note: { key: CONNECTIONS_KEYS.epoxyOnly }, link: lynxLinkOf(level, x, y) };
  const subject = { x, y };
  const rel = deviceRelations(level, x, y);
  const controls = listOf(level, rel.controls, subject, 'controls', CONNECTIONS_KEYS.noneControls);
  const controlledBy = listOf(level, rel.controlledBy, subject, 'controlledBy', CONNECTIONS_KEYS.noneControlled);
  const related = controls.rows.length + controls.more + controlledBy.rows.length + controlledBy.more > 0;
  const name = nameOf(level, rel.role, x, y);
  const caption: ConnectionCaption =
    rel.role === null && !related
      ? { key: CONNECTIONS_KEYS.noDevice, x, y, name: null }
      : { key: rel.facet?.source === 'hidden' ? CONNECTIONS_KEYS.cellHidden : CONNECTIONS_KEYS.cell, x, y, name };
  const link = linkOf(rel.role, rel.facet?.source, level.ruleset) ?? hiddenShotLinkOf(level, x, y) ?? signalButtonOf(level, x, y);
  const signalLink = signalInputLinkOf(level, link, x, y);
  return { caption, controls, controlledBy, note: noteFor(rel.role, rel, roleTileOf(rel), usesCcRules(level), isClassicCc1Level(level)), link, ...(signalLink ? { signalLink } : {}) };
}
