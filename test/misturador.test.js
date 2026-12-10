// Testes de misturador.js com PLC falso.  Rodar:  node --test test/*.test.js
'use strict';
const test    = require('node:test');
const assert  = require('node:assert/strict');
const fs      = require('fs');
const os      = require('os');
const path    = require('path');
const express = require('express');
const criarMisturador = require('../misturador');
const { montarReceitaClp } = criarMisturador;
const { pinConfere, ipConfiavel } = require('../receitas');

class FakeTag { constructor(n) { this.name = n; this.value = null; } }
const B = n => 1 << n;
const sleep = ms => new Promise(r => setTimeout(r, ms));

const PAYLOAD = {
  receitas: [
    { produto: 'MIX-60-40', mix: true, mps: { 'Cinza': 0.6, 'CINZA AMBAR': 0.4 } },
    { produto: 'MIX-PAMPA', mix: true, mps: { 'Cinza Pampa-Sul': 1 } },
    { produto: 'POZOMIX', mps: { 'Cinza': 0.9 } },
  ],
  months: [{ key: '2026-11', saidas: [{ data: '07/11', pozo7510mix: null }, { data: '08/11' }] }],
};

async function montar(o = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mix-'));
  if (o.hist) fs.writeFileSync(path.join(dir, 'misturador_bateladas.json'), JSON.stringify(o.hist));
  const mem = {
    'EA_600WF023_WT_U01_AJUSTE[9]': 512.4, 'EA_REDE_600MX022_VELOCIDADE_AJUSTE[9]': 30, 'EA_REDE_600MX022_CORRENTE_AJUSTE[9]': 4.27,
    M600MX022: B(5) | B(6) | B(8),
    V600FG044: B(1), O600FG044V01C01: true, V600FG038: B(0), O600FG038V01C01: false,
    V600FG040: 0, O600FG040V01C01: true, V600FG039: B(0), O600FG039V01C01: false,
    V600FG051: B(0), O600FG051V01C01: false, ED_600MX022_DOSAGEM: true,
  };
  if (o.rotina !== false) {
    Object.assign(mem, { MX22_PASSO: 25, MX22_PROD: 1, MX22_CAP: 1, MX22_ALVO: 600, MX22_DOSADO: 420, MX22_RCP_SEQ: 0, MX22_RCP_SEQ_AT: 0,
      MX22_BAT_SEQ: 0, MX22_BAT_RCP: 0, MX22_ALM: B(1), MX22_VAZIA: B(2), MX22_ALM_TOL_PROD: 0, MX22_RESET: false });
    for (let i = 1; i <= 4; i++) Object.assign(mem, { [`MX22_PCT[${i}]`]: 0, [`MX22_CAP_PROD[${i}]`]: 0, [`MX22_PCT_ATIVO[${i}]`]: 0, [`MX22_ACUM_KG[${i}]`]: 0 });
  }
  const escritas = [];
  const plc = {
    async readTag(t) { if (!(t.name in mem)) throw new Error('tag inexistente ' + t.name); t.value = mem[t.name]; },
    async writeTag(t) { escritas.push([t.name, t.value]); mem[t.name] = typeof t.value === 'number' ? Math.fround(t.value) : t.value; },
  };
  let tempo = new Date(2026, 10, 7, 10, 0).getTime();
  const m = criarMisturador({ Tag: FakeTag, dir, env: { RECEITAS_PIN: '9999', RECEITAS_RESTRINGIR_REDE: '0', ...(o.env || {}) }, pinConfere, ipConfiavel,
    getPayload: async () => PAYLOAD, agora: () => tempo, esperaJobMs: 2000 });
  const app = express(); app.use(express.json()); app.use(m.router);
  const srv = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  let ciclo = true; (async () => { while (ciclo) { await m.lerCiclo(plc); await sleep(20); } })();
  const get = async () => (await fetch(base + '/api/misturador')).json();
  const post = async (url, corpo, pin = '9999') => { const r = await fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-receitas-pin': pin }, body: JSON.stringify(corpo) }); return { status: r.status, corpo: await r.json() }; };
  const fechar = async () => { ciclo = false; await sleep(40); await new Promise(r => srv.close(r)); fs.rmSync(dir, { recursive: true, force: true }); };
  const api = async url => { const r = await fetch(base + url); return { status: r.status, corpo: await r.json() }; };
  return { m, plc, mem, escritas, get, post, api, fechar, dir, avancar: ms => { tempo += ms; } };
}

test('montarReceitaClp: produtos pelas cápsulas, % e validações', () => {
  const caps = { '7.1': 'Cinza', '7.2': 'Cinza', '7.3': 'CINZA AMBAR', '7.4': 'CINZA AMBAR' };
  const r = montarReceitaClp(PAYLOAD.receitas[0], caps);
  assert.deepEqual(r.pct.map(x => +x.toFixed(2)), [0.6, 0.4, 0, 0]);
  assert.deepEqual(r.capProd, [1, 1, 2, 2]);
  assert.deepEqual(r.prodMat, { 1: 'Cinza', 2: 'CINZA AMBAR' });
  assert.equal(montarReceitaClp(PAYLOAD.receitas[1], caps).erro, 'material_sem_capsula');
  assert.equal(montarReceitaClp({ mps: { Cinza: 0.5 } }, caps).erro, 'soma_invalida');
});

test('misturador: estado da tela, dosagem e seletora', async () => {
  const t = await montar();
  try {
    await t.get(); await sleep(120);
    const e = (await t.get()).estado;
    assert.equal(e.peso, 512.4);
    assert.equal(e.seletora.habilitada, true);
    assert.equal(e.capsulas.find(c => c.id === '7.3').divergente, true);
    assert.equal(e.dosagem.passoTexto, 'Dosando');
    assert.deepEqual(e.dosagem.capsulasVazias, ['7.2']);
    assert.equal(e.dosagem.alarmes[0].texto.startsWith('Cápsula vazia'), true);
  } finally { await t.fechar(); }
});

test('misturador: sem a rotina no CLP a tela funciona (dosagem = null)', async () => {
  const t = await montar({ rotina: false });
  try { await t.get(); await sleep(120); assert.equal((await t.get()).estado.dosagem, null); } finally { await t.fechar(); }
});

test('misturador: materiais das cápsulas e receita gravada no CLP', async () => {
  const t = await montar();
  try {
    let r = await t.post('/api/misturador/capsulas', { capsulas: { '7.1': 'Cinza', '7.2': 'Cinza', '7.3': 'CINZA AMBAR', '7.4': 'CINZA AMBAR' } }, '0000');
    assert.equal(r.status, 401);
    r = await t.post('/api/misturador/capsulas', { capsulas: { '7.1': 'Areia' } });
    assert.equal(r.status, 400);
    r = await t.post('/api/misturador/capsulas', { capsulas: { '7.1': 'Cinza', '7.2': 'Cinza', '7.3': 'CINZA AMBAR', '7.4': 'CINZA AMBAR' } });
    assert.equal(r.status, 200);
    const g = await t.get();
    assert.equal(g.capsulas[0].rotulo, 'Cinza Braskem');
    assert.deepEqual(g.receitasMix.map(x => x.nome), ['MIX-60-40', 'MIX-PAMPA']);

    r = await t.post('/api/misturador/receita', { usuario: 'Op', receita: 'MIX-PAMPA' });
    assert.equal(r.status, 409);
    r = await t.post('/api/misturador/receita', { usuario: 'Op', receita: 'MIX-60-40' });
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
    assert.ok(Math.abs(t.mem['MX22_PCT[1]'] - 0.6) < 1e-6);
    assert.equal(t.mem['MX22_CAP_PROD[3]'], 2);
    assert.equal(t.mem.MX22_RCP_SEQ, 1);
    assert.equal(t.escritas[t.escritas.length - 1][0], 'MX22_RCP_SEQ'); // seq por último
  } finally { await t.fechar(); }
});

test('misturador: bateladas pelo acumulador, histórico e aba Saídas do app', async () => {
  const t = await montar();
  try {
    await t.post('/api/misturador/capsulas', { capsulas: { '7.1': 'Cinza', '7.2': 'Cinza', '7.3': 'CINZA AMBAR', '7.4': 'CINZA AMBAR' } });
    await t.post('/api/misturador/receita', { usuario: 'Op', receita: 'MIX-60-40' });
    await sleep(80);                                    // primeira leitura = referência
    Object.assign(t.mem, { 'MX22_ACUM_KG[1]': 600, 'MX22_ACUM_KG[2]': 402, MX22_BAT_SEQ: 1, MX22_BAT_RCP: 1 });
    await sleep(80);
    Object.assign(t.mem, { 'MX22_ACUM_KG[1]': 1795, 'MX22_ACUM_KG[2]': 1200, MX22_BAT_SEQ: 3 }); // 2 bateladas de uma vez
    await sleep(80);
    const h = t.m._hist();
    assert.equal(h.registros.length, 2);
    assert.deepEqual(h.registros[0].kg, { Cinza: 600, 'CINZA AMBAR': 402 });
    assert.equal(h.registros[1].bateladas, 2);
    assert.equal(h.registros[0].seq, 1); assert.equal(h.registros[1].seq, 3);
    const dia = t.m.resumoPorDia()['2026-11-07'];
    assert.equal(dia.bateladas, 3); assert.equal(dia.totalKg, 2995); assert.equal(dia.receita, 'MIX-60-40');

    const payload = JSON.parse(JSON.stringify(PAYLOAD));
    assert.deepEqual(t.m.aplicarNoPayload(payload), ['07/11: 2.995 t (sem fator: menos de 3 dias corrigidos)']);
    const row = payload.months[0].saidas[0];
    assert.equal(row.pozo7510mix, 2.995);
    assert.deepEqual(row.mixConsumo, { Cinza: 1.795, 'CINZA AMBAR': 1.2 });
    assert.equal(row.receitaMix, 'MIX-60-40');
    assert.deepEqual(t.m.aplicarNoPayload(payload), []);           // sem mudança, não regrava
    // Dia seguinte: o balanceiro corrige o valor e o servidor não sobrescreve mais
    row.pozo7510mix = 3.1;
    t.avancar(14 * 3600000 + 10 * 60000);                          // 08/11 00:10 — ainda na graça:
    assert.deepEqual(t.m.aplicarNoPayload(payload), []);           // valor diferente do que o servidor gravou = balanceiro, não sobrescreve
    assert.equal(row.pozo7510mix, 3.1);
    t.avancar(10 * 60000);                                         // 08/11 00:20 — fora da graça
    assert.deepEqual(t.m.aplicarNoPayload(payload), []);
    assert.equal(row.pozo7510mix, 3.1);
    assert.ok(fs.existsSync(path.join(t.dir, 'misturador_bateladas.json')));
  } finally { await t.fechar(); }
});

test('misturador: reconhecer alarmes escreve MX22_RESET', async () => {
  const t = await montar();
  try {
    const r = await t.post('/api/misturador/reset', { usuario: 'Op' });
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
    assert.deepEqual(t.escritas.pop(), ['MX22_RESET', true]);
  } finally { await t.fechar(); }
});

test('bateladas: registros antigos sem número recebem o MX22_BAT_SEQ reconstituído', async () => {
  const ts = new Date(2026, 10, 7, 9, 0).getTime();
  const reg = n => ({ ts, bateladas: n, kg: { Cinza: 1000 * n }, totalKg: 1000 * n, receita: 'R', rcp: 1 });
  const t = await montar({ hist: { ultimoSeq: 20, ultimoAcum: [0, 0, 0, 0], registros: [reg(1), reg(2), reg(1)] } });
  try {
    const j = await t.get();
    assert.deepEqual(j.ultimos.map(r => r.seq), [20, 19, 17]);
  } finally { await t.fechar(); }
});

test('energia: integra √3·(380·Hz/60)·I·0,85 com o misturador ligado e vai para o boletim', async () => {
  const t = await montar();
  try {
    const kw = 4.27 * (380 * 30 / 60) * Math.sqrt(3) * 0.85 / 1000; // inversor a 30 Hz
    await sleep(60);                                   // primeira amostra (referência)
    for (let i = 0; i < 10; i++) { t.avancar(30000); await sleep(50); }  // 5 min ligado, passo 25 (auto)
    t.mem.M600MX022 = B(5) | B(8); t.mem.MX22_PASSO = 0;                 // desligado e parado
    t.avancar(30000); await sleep(50);
    t.avancar(10 * 60000); await sleep(50);            // buraco de 10 min (servidor parado): não conta
    const ini = new Date(2026, 10, 7).getTime();
    const r = await t.api(`/api/misturador/boletim?inicio=${ini}&fim=${ini + 86400000}`);
    assert.equal(r.status, 200);
    const d = r.corpo.dias.find(x => x.data === '2026-11-07');
    assert.ok(Math.abs(d.minLigado - 5) < 0.01, String(d.minLigado));
    assert.ok(Math.abs(d.minAuto - 5) < 0.01, String(d.minAuto));
    assert.ok(Math.abs(d.kwh - kw * 5 / 60) < 1e-3, String(d.kwh));
    assert.equal(r.corpo.tensao, 380);
    const ruim = await t.api('/api/misturador/boletim?inicio=5&fim=1');
    assert.equal(ruim.status, 400);
  } finally { await t.fechar(); }
});

test('boletim: bateladas, materiais e receitas por dia', async () => {
  const ts = new Date(2026, 10, 7, 9, 0).getTime();
  const reg = (seq, n, kgC) => ({ ts, seq, bateladas: n, kg: { Cinza: kgC, 'CINZA AMBAR': 1000 * n - kgC }, totalKg: 1000 * n, receita: 'R1', rcp: 1 });
  const t = await montar({ hist: { ultimoSeq: 13, ultimoAcum: [0, 0, 0, 0], registros: [reg(11, 1, 500), reg(13, 2, 1000)] } });
  try {
    const ini = new Date(2026, 10, 7).getTime();
    const r = await t.api(`/api/misturador/boletim?inicio=${ini}&fim=${ini + 86400000}`);
    const d = r.corpo.dias[0];
    assert.equal(d.bateladas, 3); assert.equal(d.totalKg, 3000);
    assert.deepEqual(d.kg, { Cinza: 1500, 'CINZA AMBAR': 1500 });
    assert.deepEqual(d.receitas, { R1: { bateladas: 3, kg: 3000 } });
    assert.equal(d.seqIni, 11); assert.equal(d.seqFim, 13);
    assert.equal(r.corpo.bateladas.length, 2);
    assert.equal(r.corpo.rotulos.Cinza, 'Cinza Braskem');
  } finally { await t.fechar(); }
});

test('potenciaKw: tensão do motor pela curva V/f', () => {
  const { potenciaKw } = criarMisturador;
  const k = 10 * Math.sqrt(3) * 0.85 / 1000;
  assert.ok(Math.abs(potenciaKw(10, 60) - 380 * k) < 1e-9);
  assert.ok(Math.abs(potenciaKw(10, 30) - 190 * k) < 1e-9);
  assert.ok(Math.abs(potenciaKw(10, 75) - 380 * k) < 1e-9);   // acima de 60 Hz: 380 V
  assert.ok(Math.abs(potenciaKw(10, null) - 380 * k) < 1e-9); // sem Hz: 380 V
  assert.equal(potenciaKw(-3, 60), 0);
});

test('dadosFirestore: 45 dias resumidos e bateladas só dos últimos 10 dias', async () => {
  const base = new Date(2026, 10, 7, 9, 0).getTime();
  const reg = (diasAtras, seq) => ({ ts: base - diasAtras * 86400000, seq, bateladas: 1, kg: { Cinza: 1000 }, totalKg: 1000, receita: 'R', rcp: 1 });
  const t = await montar({ hist: { ultimoSeq: 3, ultimoAcum: [0, 0, 0, 0], registros: [reg(30, 1), reg(12, 2), reg(2, 3)],
    energia: { '2026-11-05': { kwh: 1.23456, minLigado: 10, minAuto: 8 } } } });
  try {
    const d = t.m.dadosFirestore();
    assert.deepEqual(d.dias.map(x => x.data), ['2026-10-08', '2026-10-26', '2026-11-05']);
    assert.equal(d.dias[2].kwh, 1.235);
    assert.deepEqual(d.bateladas.map(x => x.seq), [3]);
    assert.equal(d.diasBateladas, 10); assert.equal(d.rotulos.Cinza, 'Cinza Braskem');
  } finally { await t.fechar(); }
});

test('boletim: produção vem da aba Saídas (balanceiro), CLP fica em totalKgClp', async () => {
  const t = await montar();
  try {
    const ini = new Date(2026, 10, 6).getTime(), fim = new Date(2026, 10, 9).getTime();
    const b = { ok: true, inicio: ini, fim, dias: [{ data: '2026-11-07', bateladas: 3, totalKg: 2995, kg: { Cinza: 1795, 'CINZA AMBAR': 1200 },
      receitas: { 'MIX-60-40': { bateladas: 3, kg: 2995 } }, kwh: 1, minLigado: 5, minAuto: 4, seqIni: 1, seqFim: 3 }], bateladas: [] };
    const p = JSON.parse(JSON.stringify(PAYLOAD));
    p.months[0].saidas[0] = { data: '07/11', pozo7510mix: 3.5, mixConsumo: { Cinza: 2.1, 'CINZA AMBAR': 1.4 }, receitaMix: 'MIX-60-40' };
    p.months[0].saidas[1] = { data: '08/11', pozo7510mix: 2, receitaMix: 'MIX-PAMPA' };          // sem batelada no CLP
    const r = t.m.comSaidas(b, p);
    assert.equal(r.fonteProducao, 'saidas');
    const [d7, d8] = r.dias;
    assert.equal(d7.totalKg, 3500); assert.equal(d7.totalKgClp, 2995); assert.ok(d7.corrigido);
    assert.ok(Math.abs(d7.kg.Cinza - 2100) < 1e-6); assert.ok(Math.abs(d7.receitas['MIX-60-40'].kg - 3500) < 1e-6);
    assert.equal(d8.totalKg, 2000); assert.equal(d8.totalKgClp, 0); assert.deepEqual(d8.kg, { 'Cinza Pampa-Sul': 2000 });
    assert.equal(b.dias[0].totalKg, 2995, 'não altera os dados do CLP');
    assert.equal(t.m.comSaidas(b, null).fonteProducao, 'clp');      // sem Firestore: só CLP
    p.months[0].saidas[0].pozo7510mix = 2.995;                        // igual ao pesado: não marca correção
    assert.ok(!t.m.comSaidas(b, p).dias[0].corrigido);
  } finally { await t.fechar(); }
});

// ── Fator de correção do Pozomix MIX (pesado CLP -> balança rodoviária) ─────
function cenarioFator(saidasNov) {
  const reg = (dia, kg) => ({ ts: new Date(2026, 10, dia, 9, 0).getTime(), seq: dia, bateladas: 1, kg: { Cinza: kg / 2, 'Cinza Pampa-Sul': kg / 2 }, totalKg: kg, receita: 'R50', rcp: 1 });
  const hist = { ultimoSeq: 7, ultimoAcum: [0, 0, 0, 0], registros: [reg(1, 90000), reg(2, 100000), reg(3, 100000), reg(4, 100000), reg(5, 100000), reg(6, 100000), reg(7, 50000)] };
  const saidas = Array.from({ length: 30 }, (_, i) => ({ data: String(i + 1).padStart(2, '0') + '/11', ...(saidasNov[i + 1] || {}) }));
  return { hist, payload: { months: [{ key: '2026-11', saidas }] } };
}
const lin = (p, dia) => p.months[0].saidas[dia - 1];

test('fator: dia corrente = pesado × (real ÷ pesado dos dias corrigidos desde a recalibração)', async () => {
  // 01/11 é antes da recalibração (desde 02/11): não entra. 05/11 igual ao pesado (balanceiro não corrigiu): não entra.
  // 06/11 ainda estimado pelo servidor (não editado): não entra. Usados: 02, 03, 04 -> (106+108+104)/300 = 1,06
  const { hist, payload } = cenarioFator({ 1: { pozo7510mix: 150 }, 2: { pozo7510mix: 106 }, 3: { pozo7510mix: 108 }, 4: { pozo7510mix: 104 },
    5: { pozo7510mix: 100 }, 6: { pozo7510mix: 107, pozo7510mixServidor: 107, pozo7510mixEstimado: 1.07 } });
  const t = await montar({ hist, env: { MISTURADOR_FATOR_DESDE: '2026-11-02' } });
  try {
    const mud = t.m.aplicarNoPayload(payload);
    const r = lin(payload, 7);
    assert.equal(r.pozo7510mix, 53); assert.equal(r.pozo7510mixPesado, 50); assert.equal(r.pozo7510mixServidor, 53); assert.equal(r.pozo7510mixEstimado, 1.06);
    assert.deepEqual(r.mixConsumo, { Cinza: 26.5, 'Cinza Pampa-Sul': 26.5 });
    assert.match(mud[0], /fator 1\.06 de 3 dias/);
    // o balanceiro lança 55 t: o servidor não mexe mais nesse dia
    r.pozo7510mix = 55;
    t.m.aplicarNoPayload(payload);
    assert.equal(r.pozo7510mix, 55); assert.equal(r.pozo7510mixServidor, 53);
    // e o dia editado passa a valer para o fator (amanhã)
    const b = t.m.comSaidas({ inicio: new Date(2026, 10, 6).getTime(), fim: new Date(2026, 10, 8).getTime(), dias: [
      { data: '2026-11-06', totalKg: 100000, kg: {}, receitas: {} }, { data: '2026-11-07', totalKg: 50000, kg: {}, receitas: {} }] }, payload);
    assert.equal(b.dias[0].estimado, true); assert.equal(b.dias[0].corrigido, undefined);
    assert.equal(b.dias[1].corrigido, true); assert.equal(b.dias[1].estimado, undefined);
  } finally { await t.fechar(); }
});

test('fator: menos de 3 dias corrigidos -> grava o pesado puro, sem marca de estimado', async () => {
  const { hist, payload } = cenarioFator({ 2: { pozo7510mix: 106 }, 3: { pozo7510mix: 108 } });
  const t = await montar({ hist, env: { MISTURADOR_FATOR_DESDE: '2026-11-02' } });
  try {
    lin(payload, 7).pozo7510mixEstimado = 1.2;   // marca velha de outro ciclo
    t.m.aplicarNoPayload(payload);
    const r = lin(payload, 7);
    assert.equal(r.pozo7510mix, 50); assert.equal(r.pozo7510mixPesado, 50); assert.equal(r.pozo7510mixEstimado, undefined);
    const j = await t.get();
    assert.equal(j.fatorApp.fator, null); assert.equal(j.fatorApp.dias, 2);
  } finally { await t.fechar(); }
});

test('fator: limitado entre 0,8 e 1,5', async () => {
  const { hist, payload } = cenarioFator({ 2: { pozo7510mix: 300 }, 3: { pozo7510mix: 300 }, 4: { pozo7510mix: 300 } });
  const t = await montar({ hist, env: { MISTURADOR_FATOR_DESDE: '2026-11-02' } });
  try {
    t.m.aplicarNoPayload(payload);
    assert.equal(lin(payload, 7).pozo7510mixEstimado, 1.5); assert.equal(lin(payload, 7).pozo7510mix, 75);
  } finally { await t.fechar(); }
});
