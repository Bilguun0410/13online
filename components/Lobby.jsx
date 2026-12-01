'use client';
import { useEffect, useRef, useState } from 'react';
import { Badge, Button, Panel } from './ui';
import { cx } from '@/lib/cx';

const INPUT = 'rounded-xl border-[3px] border-ink bg-paper px-3 py-2.5 text-ink outline-none transition-[translate,box-shadow] duration-200 ease-spring '
  + 'placeholder:text-dim focus:-translate-y-0.5 focus:bg-white focus:shadow-pink-sm';

function Field({ label, children }) {
  return (
    <label className="flex flex-col gap-1.5 font-pixel text-xs tracking-wider text-ink-2 uppercase">
      <span>{label}</span>
      {children}
    </label>
  );
}

const savedName = {
  get() { try { return localStorage.getItem('m13.name') || ''; } catch { return ''; } },
  set(v) { try { localStorage.setItem('m13.name', v); } catch {} },
};

export default function Lobby({ request, toast, onEnter, prefill }) {
  const [hostName, setHostName] = useState('');
  const [joinName, setJoinName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const joinNameRef = useRef(null);
  const joinBtnRef = useRef(null);

  useEffect(() => {
    const name = savedName.get();
    setHostName(name); setJoinName(name);
  }, []);

  useEffect(() => {
    if (!prefill?.code) return;
    setJoinCode(String(prefill.code).toUpperCase().slice(0, 4));
    (savedName.get() ? joinBtnRef : joinNameRef).current?.focus();
  }, [prefill]);

  const host = async e => {
    e.preventDefault();
    const playerName = hostName.trim();
    savedName.set(playerName);
    const res = await request('create_room', { playerName });
    if (!res.success) return toast(res.error);
    onEnter(res);
  };

  const join = async e => {
    e.preventDefault();
    const playerName = joinName.trim();
    savedName.set(playerName);
    const res = await request('join_room', { roomId: joinCode.trim().toUpperCase(), playerName });
    if (!res.success) return toast(res.error);
    onEnter(res);
  };

  return (
    <>
      {/* Title screen */}
      <div className="relative isolate mx-auto mt-6 mb-10 max-w-170 px-2 text-center">
        <div aria-hidden="true" className="speed-lines absolute -inset-x-24 -inset-y-20 -z-10 [mask-image:radial-gradient(closest-side,black_55%,transparent)]" />
        <p className="font-pixel text-sm tracking-[.3em] text-ink-2">— BIG TWO · THIRTEEN —</p>
        <h2 className="mt-2 -skew-x-6 font-display text-[clamp(44px,11vw,96px)] leading-none text-sun text-outline [text-shadow:6px_7px_0_var(--color-soft)]">
          Монгол <span className="text-acc">13</span>
        </h2>
        <p className="mx-auto mt-5 max-w-120 leading-relaxed text-ink-2">
          Host a table, share the 4-letter code, and fill empty seats with bots. Shed all 13 cards first; 30 penalty points and you&apos;re K.O.
        </p>
        <p className="mt-4 animate-blink font-pixel text-sm tracking-widest text-acc">▶ PRESS START</p>
      </div>

      <div className="mx-auto grid max-w-190 grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-6">
        <Panel as="form" pad="p-5 pt-6" className="flex flex-col gap-4" onSubmit={host} autoComplete="off">
          <Badge>1P · HOST</Badge>
          <h3 className="-skew-x-6 font-display text-lg">Host a game</h3>
          <Field label="Your name">
            <input className={cx(INPUT, 'font-sans text-[15px] font-bold')} value={hostName} onChange={e => setHostName(e.target.value)} maxLength={16} placeholder="e.g. Kazue" required />
          </Field>
          <Button variant="primary" type="submit" className="mt-auto">Create Room</Button>
        </Panel>
        <Panel as="form" pad="p-5 pt-6" className="flex flex-col gap-4" onSubmit={join} autoComplete="off">
          <Badge tone="sun">2P · JOIN</Badge>
          <h3 className="-skew-x-6 font-display text-lg">Join a game</h3>
          <Field label="Room code">
            <input
              className={cx(INPUT, 'text-center font-display text-2xl tracking-[.4em] uppercase')}
              value={joinCode} maxLength={4} placeholder="ABCD" required
              onChange={e => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            />
          </Field>
          <Field label="Your name">
            <input ref={joinNameRef} className={cx(INPUT, 'font-sans text-[15px] font-bold')} value={joinName} onChange={e => setJoinName(e.target.value)} maxLength={16} placeholder="e.g. Bat" required />
          </Field>
          <Button ref={joinBtnRef} variant="primary" type="submit" className="mt-auto">Join Room</Button>
        </Panel>
      </div>
    </>
  );
}
