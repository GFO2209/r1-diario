// Gera PDFs de TESTE (conteúdo fictício) para validar o importador. Não são provas reais.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const opts = 'ABCDE'.split('');
const mk = (n, stem, options) => `<div class="q"><p><b>QUESTÃO ${n}</b></p><p>${stem}</p>${options.map((o, i) => `<p>(${opts[i]}) ${o}</p>`).join('')}</div>`;

const sections = [
  ['CLÍNICA MÉDICA', [
    ['Homem de 60 anos com dor torácica há 2 horas e supradesnivelamento do segmento ST em parede inferior. Qual a conduta inicial mais adequada para reperfusão quando a angioplastia primária está disponível em até 90 minutos?', ['Angioplastia primária.', 'Trombólise com estreptoquinase.', 'Observação clínica.', 'Cintilografia miocárdica.', 'Teste ergométrico.']],
    ['Mulher de 30 anos com poliúria, polidipsia e glicemia de jejum de 250 mg/dL em duas ocasiões. O diagnóstico é de diabetes. A respeito da cetoacidose, assinale a correta.', ['Ocorre só no tipo 2.', 'Cursa com acidose metabólica de ânion gap aumentado.', 'Tem pH sempre normal.', 'Dispensa hidratação.', 'Não altera o potássio corporal total.']],
    ['Observe a figura a seguir, que mostra um traçado. <br><img id="fig" width="220" height="120"> <br>Sobre esse achado, é correto afirmar:', ['Sugere hipercalemia.', 'Sugere hipocalcemia.', 'É normal.', 'Indica hipotermia.', 'Indica hipocalemia.']],
  ]],
  ['CIRURGIA GERAL', [
    ['Paciente de 40 anos, vítima de queda de 5 metros, chega com Glasgow 7. A prioridade no atendimento inicial é:', ['Via aérea com proteção da coluna cervical.', 'Tomografia de crânio.', 'Radiografia de bacia.', 'Analgesia.', 'Sondagem vesical.']],
    ['Sobre a hérnia inguinal direta, assinale a alternativa correta:', ['É lateral aos vasos epigástricos.', 'Passa pelo triângulo de Hesselbach.', 'É sempre congênita.', 'Passa pelo canal femoral.', 'Ocorre na linha semilunar.']],
  ]],
  ['PEDIATRIA', [
    ['Qual o principal agente da bronquiolite viral aguda?', ['VSR', 'Adenovírus', 'Rinovírus', 'Influenza', 'Metapneumovírus']],
  ]],
  ['MEDICINA PREVENTIVA E SOCIAL', [
    ['Um ensaio mostrou risco de 20% no controle e 15% no tratamento. O NNT é:', ['5', '20', '25', '4', '0,05']],
  ]],
];

let n = 0;
const body = sections.map(([title, qs]) => `<h2>${title}</h2>` + qs.map(([s, o]) => mk(++n, s, o)).join('')).join('');
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@page { size: A4; margin: 22mm 14mm 18mm 14mm; }
body { font-family: Arial, sans-serif; font-size: 10.5pt; }
.hdr { position: fixed; top: -14mm; left: 0; right: 0; text-align: center; font-size: 9pt; }
.cols { columns: 2; column-gap: 10mm; }
.q { break-inside: avoid; margin-bottom: 8mm; }
h2 { font-size: 11pt; column-span: none; }
p { margin: 1.2mm 0; }
</style></head><body>
<div class="hdr">PROCESSO SELETIVO FICTÍCIO DE TESTE — RESIDÊNCIA MÉDICA — CADERNO A</div>
<p style="text-align:center">INSTRUÇÕES: este caderno contém ${n} questões. Leia com atenção. 1. Use caneta azul.</p>
<div class="cols">${body}</div>
<script>
const c = document.createElement('canvas'); c.width = 440; c.height = 240; const g = c.getContext('2d');
g.fillStyle = '#fff'; g.fillRect(0,0,440,240); g.strokeStyle = '#c00'; g.lineWidth = 4; g.beginPath();
for (let x = 0; x < 440; x += 4) g.lineTo(x, 120 + Math.sin(x / 9) * 60 * (x % 88 < 20 ? 1 : 0.2)); g.stroke();
document.getElementById('fig').src = c.toDataURL('image/png');
</script></body></html>`;

const key1 = `<!doctype html><html><body style="font-family:Arial">
<h3>GABARITO DEFINITIVO — TESTE</h3>
<table border="1" cellpadding="4"><tr>${Array.from({ length: n }, (_, i) => `<td>${i + 1}</td>`).join('')}</tr>
<tr>${['A', 'B', 'A', 'A', 'B', 'A', 'B'].map((x, i) => `<td>${i === 2 ? 'ANULADA' : x}</td>`).join('')}</tr></table>
</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent(html, { waitUntil: 'load' });
await page.waitForTimeout(200);
writeFileSync(process.argv[2] + '/prova-teste.pdf', await page.pdf({ format: 'A4', printBackground: true }));
await page.setContent(key1);
writeFileSync(process.argv[2] + '/gabarito-teste.pdf', await page.pdf({ format: 'A4' }));
await browser.close();
console.log('ok', n, 'questões');
