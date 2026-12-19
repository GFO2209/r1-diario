/**
 * Pacote de DEMONSTRAÇÃO.
 * Questões autorais, escritas para testar o fluxo do aplicativo. NÃO são questões de provas
 * de residência, não têm instituição/banca e ficam marcadas como origem "demonstracao".
 * Por padrão ficam fora dos simulados (Configurações → "Incluir questões de demonstração").
 */
import type { AreaId, Difficulty, Exam, Letter, Question } from '../domain/types';
import { contentHash } from '../domain/util';
import { db } from './db';

export const DEMO_EXAM_ID = 'demo-exam';
const DEMO_VERSION = 1;
const AUTHOR = 'Questão autoral de demonstração — não é de prova';

interface DemoQ {
  key: string;
  area: AreaId;
  topic: string;
  difficulty: Difficulty;
  stem: string;
  options: [string, string, string, string, string];
  correct: Letter;
  text: string;
  perOption: Record<Letter, string>;
  references?: string[];
}

const DEMO: DemoQ[] = [
  {
    key: 'cad-potassio', area: 'clinica', topic: 'Endocrinologia', difficulty: 'media',
    stem: 'Homem de 22 anos, com diabetes mellitus tipo 1, chega ao pronto-socorro com vômitos, dor abdominal e respiração de Kussmaul. Exames: glicemia 480 mg/dL, pH 7,10, bicarbonato 8 mEq/L, cetonemia positiva e potássio sérico 2,9 mEq/L. Já foi iniciada hidratação venosa com solução fisiológica 0,9%. Em relação à insulinoterapia, qual é a conduta mais adequada?',
    options: [
      'Iniciar imediatamente insulina regular intravenosa em bolus seguida de infusão contínua.',
      'Repor potássio por via intravenosa e adiar o início da insulina até a correção da hipocalemia.',
      'Administrar bicarbonato de sódio e só então iniciar a insulina.',
      'Iniciar insulina de ação prolongada por via subcutânea.',
      'Suspender a hidratação venosa até a normalização do potássio.',
    ],
    correct: 'B',
    text: 'Na cetoacidose diabética a insulina desloca o potássio para o intracelular. Com potássio já baixo, iniciá-la pode precipitar hipocalemia grave e arritmias. Os protocolos orientam repor potássio e adiar a insulina enquanto o potássio estiver abaixo do limiar de segurança (classicamente < 3,3 mEq/L; o consenso internacional de 2024 usa < 3,5 mmol/L). Com K = 2,9 mEq/L, ambos os critérios indicam adiar.',
    perOption: {
      A: 'Incorreta: a insulina com K = 2,9 mEq/L agrava a hipocalemia e aumenta o risco de arritmia. O bolus também não é obrigatório nos protocolos atuais.',
      B: 'Correta: hidratação + reposição de potássio primeiro; a insulina é iniciada quando o potássio atinge o limiar de segurança.',
      C: 'Incorreta: bicarbonato fica reservado para acidose muito grave (pH < 6,9–7,0) e também desloca potássio para dentro das células, piorando a hipocalemia.',
      D: 'Incorreta: na cetoacidose moderada/grave usa-se insulina de ação rápida/regular em infusão; a basal subcutânea entra na transição, não no início.',
      E: 'Incorreta: a hidratação é a primeira e mais importante medida; não deve ser suspensa.',
    },
    references: [
      'Kitabchi AE et al. Hyperglycemic crises in adult patients with diabetes. Diabetes Care, 2009.',
      'Umpierrez GE et al. Hyperglycemic Crises in Adults With Diabetes: A Consensus Report. Diabetes Care, 2024.',
    ],
  },
  {
    key: 'hiponatremia', area: 'clinica', topic: 'Nefrologia', difficulty: 'media',
    stem: 'Mulher de 70 anos, em uso de diurético tiazídico, apresenta hiponatremia crônica (sódio 112 mEq/L), sem convulsões ou rebaixamento do nível de consciência. Durante a correção, qual é o limite aproximado de elevação do sódio sérico nas primeiras 24 horas e qual complicação esse limite pretende evitar?',
    options: [
      'Cerca de 20 mEq/L; edema cerebral.',
      'Cerca de 8 a 10 mEq/L; síndrome de desmielinização osmótica.',
      'Cerca de 15 mEq/L; hemorragia subaracnóidea.',
      'Não há limite na hiponatremia crônica, pois a desmielinização só ocorre na aguda.',
      'Cerca de 2 mEq/L; herniação cerebral.',
    ],
    correct: 'B',
    text: 'Na hiponatremia crônica o cérebro se adapta eliminando osmólitos; a correção rápida desidrata os neurônios e pode causar síndrome de desmielinização osmótica (mielinólise pontina/extrapontina). As recomendações limitam a elevação a cerca de 8–10 mEq/L em 24 h (limites menores em pacientes de alto risco).',
    perOption: {
      A: 'Incorreta: 20 mEq/L em 24 h é correção excessiva; o edema cerebral é risco da hiponatremia aguda não tratada, não da correção.',
      B: 'Correta: limite de ~8–10 mEq/L/24 h para prevenir desmielinização osmótica.',
      C: 'Incorreta: valor acima do recomendado e complicação sem relação com a correção do sódio.',
      D: 'Incorreta: é justamente na crônica que o risco de desmielinização é maior.',
      E: 'Incorreta: 2 mEq/L é correção insuficiente como meta; herniação não é a complicação da correção rápida.',
    },
  },
  {
    key: 'curb65', area: 'clinica', topic: 'Pneumologia', difficulty: 'facil',
    stem: 'Na avaliação de gravidade da pneumonia adquirida na comunidade pelo escore CURB-65, qual dos itens abaixo NÃO faz parte do escore?',
    options: ['Confusão mental.', 'Ureia elevada.', 'Frequência respiratória ≥ 30 irpm.', 'Saturação periférica de oxigênio < 90%.', 'Idade ≥ 65 anos.'],
    correct: 'D',
    text: 'CURB-65: Confusão, Ureia elevada, frequência Respiratória ≥ 30, pressão arterial baixa (PAS < 90 ou PAD ≤ 60 mmHg) e idade ≥ 65 anos. A hipoxemia é critério importante para internação, mas não compõe o CURB-65.',
    perOption: {
      A: 'Incorreta (faz parte): C de Confusion.',
      B: 'Incorreta (faz parte): U de Urea.',
      C: 'Incorreta (faz parte): R de Respiratory rate ≥ 30.',
      D: 'Correta: a saturação não é item do CURB-65, embora hipoxemia indique gravidade e necessidade de internação.',
      E: 'Incorreta (faz parte): 65 de idade ≥ 65 anos.',
    },
  },
  {
    key: 'ecg-hipercalemia', area: 'clinica', topic: 'Nefrologia', difficulty: 'facil',
    stem: 'Paciente com doença renal crônica e potássio sérico de 6,8 mEq/L realiza eletrocardiograma. Qual é a alteração eletrocardiográfica mais precoce e característica desse distúrbio?',
    options: ['Ondas T apiculadas e simétricas.', 'Onda U proeminente.', 'Encurtamento do intervalo QT.', 'Onda J de Osborn.', 'Prolongamento do intervalo QT por alargamento do segmento ST.'],
    correct: 'A',
    text: 'A hipercalemia altera a repolarização: o primeiro achado costuma ser a onda T apiculada ("em tenda"). Com a piora surgem achatamento da onda P, alargamento do QRS, padrão sinusoidal e risco de assistolia/FV.',
    perOption: {
      A: 'Correta: T apiculada é o achado inicial clássico da hipercalemia.',
      B: 'Incorreta: onda U proeminente é típica de hipocalemia.',
      C: 'Incorreta: QT curto sugere hipercalcemia.',
      D: 'Incorreta: onda J de Osborn é típica de hipotermia.',
      E: 'Incorreta: QT longo por ST alargado é característico de hipocalcemia.',
    },
  },
  {
    key: 'tb-esquema', area: 'clinica', topic: 'Infectologia', difficulty: 'media',
    stem: 'Adulto de 35 anos, sem tratamento prévio, tem diagnóstico de tuberculose pulmonar com baciloscopia positiva e teste rápido molecular sem resistência à rifampicina. Qual é o esquema básico recomendado pelo Ministério da Saúde?',
    options: [
      '2 meses de rifampicina, isoniazida, pirazinamida e etambutol, seguidos de 4 meses de rifampicina e isoniazida (2RHZE/4RH).',
      '2 meses de rifampicina, isoniazida e pirazinamida, seguidos de 4 meses de rifampicina e isoniazida (2RHZ/4RH).',
      '6 meses de isoniazida isolada.',
      '2 meses de RHZE seguidos de 10 meses de RH.',
      'Estreptomicina, etambutol e levofloxacino por 12 meses.',
    ],
    correct: 'A',
    text: 'O esquema básico para adultos e adolescentes com tuberculose pulmonar sem resistência é 2RHZE/4RH (fase intensiva de 2 meses com quatro fármacos e fase de manutenção de 4 meses com rifampicina + isoniazida).',
    perOption: {
      A: 'Correta: esquema básico 2RHZE/4RH.',
      B: 'Incorreta: esquema antigo sem etambutol, substituído no Brasil em 2009 pela inclusão do etambutol na fase intensiva.',
      C: 'Incorreta: isoniazida isolada é tratamento da infecção latente, nunca da doença ativa (risco de resistência).',
      D: 'Incorreta: manutenção prolongada (10 meses) é usada em meningoencefalite e formas osteoarticulares.',
      E: 'Incorreta: esquema não indicado para tuberculose sensível.',
    },
    references: ['Brasil. Ministério da Saúde. Manual de Recomendações para o Controle da Tuberculose no Brasil, 2ª ed., 2019.'],
  },
  {
    key: 'glasgow', area: 'cirurgia', topic: 'Trauma', difficulty: 'facil',
    stem: 'Vítima de colisão automobilística abre os olhos apenas à pressão/estímulo doloroso, emite sons incompreensíveis e retira o membro ao estímulo doloroso. Qual a pontuação na escala de coma de Glasgow e a conduta indicada em relação à via aérea?',
    options: [
      '8 pontos; estabelecer via aérea definitiva.',
      '9 pontos; manter observação com oxigênio por máscara.',
      '7 pontos; cânula orofaríngea e reavaliação.',
      '10 pontos; colar cervical e tomografia antes de qualquer intervenção na via aérea.',
      '6 pontos; ventilação com bolsa-válvula-máscara até a chegada ao centro cirúrgico.',
    ],
    correct: 'A',
    text: 'Abertura ocular à pressão = 2; sons incompreensíveis = 2; retirada ao estímulo (flexão normal) = 4. Total = 8. Glasgow ≤ 8 indica via aérea definitiva (intubação), com proteção da coluna cervical.',
    perOption: {
      A: 'Correta: 2 + 2 + 4 = 8; Glasgow ≤ 8 é indicação de via aérea definitiva.',
      B: 'Incorreta: soma errada (retirada vale 4, não 5).',
      C: 'Incorreta: soma errada; a cânula não protege a via aérea de forma definitiva.',
      D: 'Incorreta: soma errada e conduta postergaria a proteção da via aérea.',
      E: 'Incorreta: soma errada; bolsa-válvula-máscara é ponte, não via aérea definitiva.',
    },
  },
  {
    key: 'rovsing', area: 'cirurgia', topic: 'Abdome agudo', difficulty: 'facil',
    stem: 'Paciente com suspeita de apendicite aguda refere dor na fossa ilíaca direita quando o examinador comprime a fossa ilíaca esquerda. Esse achado corresponde ao sinal de:',
    options: ['Blumberg.', 'Rovsing.', 'Psoas.', 'Obturador.', 'Murphy.'],
    correct: 'B',
    text: 'Sinal de Rovsing: dor na fossa ilíaca direita à compressão da fossa ilíaca esquerda, pelo deslocamento de gases e conteúdo em direção ao ceco inflamado.',
    perOption: {
      A: 'Incorreta: Blumberg é a dor à descompressão brusca no ponto de McBurney (irritação peritoneal).',
      B: 'Correta: definição do sinal de Rovsing.',
      C: 'Incorreta: sinal do psoas é dor à extensão/flexão contra resistência da coxa direita (apêndice retrocecal).',
      D: 'Incorreta: sinal do obturador é dor à rotação interna da coxa flexionada (apêndice pélvico).',
      E: 'Incorreta: Murphy é a interrupção da inspiração à palpação do hipocôndrio direito (colecistite).',
    },
  },
  {
    key: 'hernia-direta', area: 'cirurgia', topic: 'Hérnias e parede abdominal', difficulty: 'media',
    stem: 'Durante herniorrafia inguinal, identifica-se saco herniário que se exterioriza medialmente aos vasos epigástricos inferiores, através do assoalho (parede posterior) do canal inguinal. Trata-se de hérnia:',
    options: ['Inguinal indireta.', 'Inguinal direta.', 'Femoral.', 'De Spiegel.', 'Obturadora.'],
    correct: 'B',
    text: 'A hérnia inguinal direta protrui pela parede posterior do canal inguinal, dentro do triângulo de Hesselbach (vasos epigástricos inferiores, borda lateral do reto abdominal e ligamento inguinal), portanto medial aos vasos epigástricos.',
    perOption: {
      A: 'Incorreta: a indireta passa pelo anel inguinal profundo, lateral aos vasos epigástricos inferiores.',
      B: 'Correta: medial aos vasos epigástricos, pelo triângulo de Hesselbach.',
      C: 'Incorreta: a femoral passa abaixo do ligamento inguinal, pelo canal femoral.',
      D: 'Incorreta: a de Spiegel ocorre na linha semilunar, fora do canal inguinal.',
      E: 'Incorreta: a obturadora passa pelo forame obturado, na pelve.',
    },
  },
  {
    key: 'colecistite-usg', area: 'cirurgia', topic: 'Cirurgia do aparelho digestivo', difficulty: 'facil',
    stem: 'Mulher de 45 anos com dor em hipocôndrio direito há 24 horas, febre e sinal de Murphy positivo. Qual é o exame de imagem inicial de escolha para confirmar a hipótese de colecistite aguda?',
    options: [
      'Tomografia computadorizada de abdome com contraste.',
      'Ultrassonografia de abdome.',
      'Colangiopancreatografia retrógrada endoscópica (CPRE).',
      'Colangiorressonância.',
      'Radiografia simples de abdome.',
    ],
    correct: 'B',
    text: 'A ultrassonografia é o exame inicial: é acessível, sem radiação e mostra cálculos, espessamento da parede, líquido pericolecístico e Murphy ultrassonográfico.',
    perOption: {
      A: 'Incorreta: a TC é útil em complicações ou dúvida diagnóstica, mas tem menor sensibilidade para cálculos que a USG.',
      B: 'Correta: USG é o exame inicial de escolha.',
      C: 'Incorreta: CPRE é invasiva e indicada para coledocolitíase/colangite, não para diagnosticar colecistite.',
      D: 'Incorreta: colangiorressonância avalia a via biliar principal; não é o exame inicial.',
      E: 'Incorreta: radiografia simples tem baixa sensibilidade (a maioria dos cálculos não é radiopaca).',
    },
    references: ['Tokyo Guidelines 2018 (TG18) — diagnóstico e gravidade da colecistite aguda. J Hepatobiliary Pancreat Sci, 2018.'],
  },
  {
    key: 'sulfato-mg', area: 'go', topic: 'Doenças hipertensivas na gestação', difficulty: 'facil',
    stem: 'Gestante com pré-eclâmpsia com sinais de gravidade, em uso de sulfato de magnésio, apresenta abolição do reflexo patelar e frequência respiratória de 10 irpm. Qual é a conduta?',
    options: [
      'Manter a dose e reavaliar em 4 horas.',
      'Suspender a infusão de sulfato de magnésio e administrar gluconato de cálcio 10% por via intravenosa.',
      'Aumentar a dose de manutenção para prevenir eclâmpsia.',
      'Substituir o sulfato de magnésio por diazepam.',
      'Administrar naloxona intravenosa.',
    ],
    correct: 'B',
    text: 'Abolição do reflexo patelar e depressão respiratória são sinais de intoxicação por magnésio. Deve-se suspender a infusão e administrar o antídoto, gluconato de cálcio 10% (10 mL IV lento), com suporte ventilatório se necessário.',
    perOption: {
      A: 'Incorreta: há sinais de intoxicação; manter a dose pode levar a parada respiratória.',
      B: 'Correta: suspender e administrar gluconato de cálcio.',
      C: 'Incorreta: aumentar a dose agravaria a intoxicação.',
      D: 'Incorreta: o sulfato de magnésio é superior ao diazepam na prevenção/tratamento da eclâmpsia; o problema aqui é toxicidade, não falha.',
      E: 'Incorreta: naloxona reverte opioides, não magnésio.',
    },
  },
  {
    key: 'anti-d', area: 'go', topic: 'Pré-natal', difficulty: 'media',
    stem: 'Gestante com tipagem O Rh negativo, parceiro Rh positivo, apresenta Coombs indireto negativo com 28 semanas de gestação. Qual é a conduta mais adequada para prevenção da aloimunização?',
    options: [
      'Administrar imunoglobulina anti-D por volta de 28 semanas e novamente até 72 horas após o parto, se o recém-nascido for Rh positivo.',
      'Nenhuma conduta até o parto; a imunoglobulina só é indicada no puerpério.',
      'Administrar imunoglobulina anti-D apenas se o Coombs indireto se tornar positivo.',
      'Realizar cordocentese para tipagem fetal antes de qualquer conduta.',
      'Indicar interrupção da gestação com 37 semanas.',
    ],
    correct: 'A',
    text: 'Com Coombs indireto negativo a gestante ainda não está sensibilizada. Diretrizes internacionais recomendam profilaxia anti-D por volta de 28 semanas e no pós-parto (até 72 h) se o RN for Rh positivo, além de doses após eventos sensibilizantes. A oferta rotineira no pré-natal pode variar entre serviços.',
    perOption: {
      A: 'Correta: profilaxia anteparto (~28 semanas) e pós-parto se RN Rh positivo.',
      B: 'Incorreta: parte das sensibilizações ocorre no 3º trimestre; a profilaxia anteparto as reduz.',
      C: 'Incorreta: com Coombs positivo a paciente já está sensibilizada e a imunoglobulina não tem mais efeito preventivo.',
      D: 'Incorreta: cordocentese é invasiva e não está indicada para decidir profilaxia.',
      E: 'Incorreta: não há indicação de interrupção em gestante não sensibilizada.',
    },
    references: [
      'ACOG Practice Bulletin No. 181: Prevention of Rh D Alloimmunization, 2017.',
      'NICE Technology Appraisal TA156: Routine antenatal anti-D prophylaxis for women who are rhesus D negative, 2008.',
    ],
  },
  {
    key: 'hpp-atonia', area: 'go', topic: 'Hemorragias da gestação', difficulty: 'facil',
    stem: 'Puérpera, 30 minutos após parto vaginal, apresenta sangramento vaginal volumoso. Ao exame, o útero está amolecido e palpável acima da cicatriz umbilical. Qual é a causa mais provável e o uterotônico de primeira linha?',
    options: [
      'Atonia uterina; ocitocina.',
      'Retenção placentária; metilergometrina.',
      'Laceração de trajeto; misoprostol.',
      'Coagulopatia; ácido tranexâmico isolado.',
      'Inversão uterina; ocitocina.',
    ],
    correct: 'A',
    text: 'A atonia uterina é a principal causa de hemorragia pós-parto; útero amolecido e aumentado confirma o quadro. Ocitocina é o uterotônico de primeira linha, associada a massagem uterina; o ácido tranexâmico é recomendado como adjuvante precoce (até 3 h do parto).',
    perOption: {
      A: 'Correta: atonia é a causa mais comum e a ocitocina é a primeira linha.',
      B: 'Incorreta: retenção placentária é possível, mas o útero amolecido aponta atonia; metilergometrina é segunda linha e contraindicada em hipertensas.',
      C: 'Incorreta: laceração cursa com útero contraído; misoprostol não é primeira linha.',
      D: 'Incorreta: ácido tranexâmico é adjuvante, não substitui uterotônico.',
      E: 'Incorreta: na inversão uterina o fundo não é palpável na posição habitual; a ocitocina só entra após a reposição do útero.',
    },
    references: ['WHO recommendation on tranexamic acid for the treatment of postpartum haemorrhage, 2017.'],
  },
  {
    key: 'dmg-jejum', area: 'go', topic: 'Diabetes gestacional', difficulty: 'media',
    stem: 'Gestante com 10 semanas, sem diagnóstico prévio de diabetes, apresenta glicemia de jejum de 95 mg/dL na primeira consulta de pré-natal. Segundo os critérios adotados no Brasil, essa paciente tem:',
    options: [
      'Resultado normal; deve realizar TOTG 75 g entre 24 e 28 semanas.',
      'Diabetes mellitus gestacional.',
      'Diabetes mellitus diagnosticado na gestação (prévio).',
      'Glicemia limítrofe; repetir a glicemia de jejum em uma semana.',
      'Hipoglicemia de jejum.',
    ],
    correct: 'B',
    text: 'Pelos critérios adotados no Brasil (baseados no IADPSG/OMS), glicemia de jejum entre 92 e 125 mg/dL em qualquer idade gestacional define diabetes mellitus gestacional; ≥ 126 mg/dL define diabetes diagnosticado na gestação.',
    perOption: {
      A: 'Incorreta: 95 mg/dL já ultrapassa o limiar de 92 mg/dL; o TOTG não é necessário para o diagnóstico.',
      B: 'Correta: jejum entre 92 e 125 mg/dL = DMG.',
      C: 'Incorreta: seria necessário jejum ≥ 126 mg/dL (ou outros critérios de DM).',
      D: 'Incorreta: não há categoria "limítrofe" que exija repetição nesse protocolo.',
      E: 'Incorreta: 95 mg/dL não é hipoglicemia.',
    },
    references: ['OPAS/Ministério da Saúde/FEBRASGO/SBD. Rastreamento e diagnóstico de diabetes mellitus gestacional no Brasil, 2016.'],
  },
  {
    key: 'bronquiolite', area: 'pediatria', topic: 'Infecções respiratórias', difficulty: 'facil',
    stem: 'Lactente de 4 meses, previamente hígido, com coriza há 3 dias, tosse, sibilos e crepitações difusas. Está ativo, aceitando bem o seio materno, com SpO2 de 95% em ar ambiente e sem tiragem. Qual o agente mais provável e a conduta?',
    options: [
      'Vírus sincicial respiratório; medidas de suporte (hidratação, desobstrução nasal) e orientação sobre sinais de alarme.',
      'Vírus sincicial respiratório; salbutamol inalatório a cada 4 horas.',
      'Streptococcus pneumoniae; amoxicilina por 10 dias.',
      'Vírus sincicial respiratório; corticoide sistêmico por 5 dias.',
      'Influenza; oseltamivir em todos os casos.',
    ],
    correct: 'A',
    text: 'Quadro típico de bronquiolite viral aguda, cujo principal agente é o VSR. O tratamento é de suporte; broncodilatadores e corticoides não são recomendados de rotina por não alterarem desfechos.',
    perOption: {
      A: 'Correta: VSR e tratamento de suporte com orientação de sinais de alarme.',
      B: 'Incorreta: broncodilatadores não são recomendados de rotina na bronquiolite.',
      C: 'Incorreta: o quadro é viral; antibiótico não está indicado sem sinais de infecção bacteriana.',
      D: 'Incorreta: corticoide sistêmico não traz benefício na bronquiolite.',
      E: 'Incorreta: não há indicação de oseltamivir para todos; o agente mais provável é o VSR.',
    },
    references: ['Ralston SL et al. Clinical Practice Guideline: The Diagnosis, Management, and Prevention of Bronchiolitis. Pediatrics, 2014.'],
  },
  {
    key: 'ictericia-24h', area: 'pediatria', topic: 'Neonatologia', difficulty: 'facil',
    stem: 'Recém-nascido a termo, com 18 horas de vida, apresenta icterícia visível até o abdome. Qual é a interpretação e conduta mais adequadas?',
    options: [
      'Icterícia fisiológica; orientar banho de sol e alta.',
      'Icterícia patológica; dosar bilirrubinas e investigar hemólise (tipagem materna e do RN, Coombs direto).',
      'Icterícia do leite materno; suspender a amamentação por 48 horas.',
      'Icterícia fisiológica; reavaliar apenas na consulta do 7º dia.',
      'Icterícia esperada; fototerapia só é indicada após 72 horas de vida.',
    ],
    correct: 'B',
    text: 'Icterícia que surge nas primeiras 24 horas de vida é sempre considerada patológica, frequentemente por hemólise (incompatibilidade ABO/Rh). Exige dosagem de bilirrubinas e investigação.',
    perOption: {
      A: 'Incorreta: icterícia < 24 h não é fisiológica; banho de sol não é tratamento.',
      B: 'Correta: icterícia precoce exige investigação imediata.',
      C: 'Incorreta: a icterícia do leite materno é tardia (após a 1ª semana) e não exige suspensão rotineira.',
      D: 'Incorreta: adiar a avaliação expõe ao risco de hiperbilirrubinemia grave.',
      E: 'Incorreta: a indicação de fototerapia depende do nível de bilirrubina para a idade em horas, não de um mínimo de 72 h.',
    },
  },
  {
    key: 'sarampo', area: 'pediatria', topic: 'Doenças exantemáticas', difficulty: 'facil',
    stem: 'Criança de 5 anos, não vacinada, com febre alta, tosse, coriza e conjuntivite há 3 dias, apresenta pequenas manchas branco-acinzentadas na mucosa jugal e, a seguir, exantema maculopapular de progressão craniocaudal. Qual é o diagnóstico mais provável?',
    options: ['Rubéola.', 'Sarampo.', 'Exantema súbito.', 'Eritema infeccioso.', 'Escarlatina.'],
    correct: 'B',
    text: 'Pródromo com tosse, coriza e conjuntivite, manchas de Koplik e exantema craniocaudal são característicos do sarampo — doença de notificação compulsória imediata.',
    perOption: {
      A: 'Incorreta: rubéola tem pródromo leve, linfadenopatia retroauricular/occipital e não tem manchas de Koplik.',
      B: 'Correta: tríade catarral + Koplik + exantema craniocaudal.',
      C: 'Incorreta: no exantema súbito o exantema surge quando a febre desaparece, em lactentes.',
      D: 'Incorreta: eritema infeccioso causa face "esbofeteada" e exantema rendilhado.',
      E: 'Incorreta: escarlatina tem exantema áspero, língua em framboesa e sinal de Pastia.',
    },
  },
  {
    key: 'kawasaki', area: 'pediatria', topic: 'Cardiologia pediátrica', difficulty: 'media',
    stem: 'Criança de 3 anos com febre há 6 dias, conjuntivite bilateral não exsudativa, lábios fissurados, língua em framboesa, edema endurado de mãos e pés e linfonodo cervical de 2 cm. Qual o diagnóstico e o tratamento?',
    options: [
      'Escarlatina; penicilina benzatina.',
      'Doença de Kawasaki; imunoglobulina intravenosa e ácido acetilsalicílico.',
      'Sarampo; vitamina A.',
      'Mononucleose infecciosa; tratamento de suporte.',
      'Síndrome de Stevens-Johnson; corticoide sistêmico isolado.',
    ],
    correct: 'B',
    text: 'Febre ≥ 5 dias com alterações de mucosas, conjuntivite não exsudativa, alterações de extremidades e linfadenopatia cervical preenchem critérios de doença de Kawasaki. O tratamento é imunoglobulina IV (2 g/kg) e AAS, para reduzir o risco de aneurismas coronarianos; ecocardiograma é obrigatório.',
    perOption: {
      A: 'Incorreta: escarlatina não cursa com conjuntivite e alterações de extremidades desse tipo; a febre responde ao antibiótico.',
      B: 'Correta: critérios clássicos de Kawasaki; IGIV + AAS.',
      C: 'Incorreta: sarampo teria pródromo catarral, Koplik e exantema craniocaudal.',
      D: 'Incorreta: mononucleose cursa com faringite exsudativa e linfadenopatia generalizada.',
      E: 'Incorreta: Stevens-Johnson tem lesões bolhosas/necrose de mucosas, geralmente desencadeadas por fármacos.',
    },
    references: ['McCrindle BW et al. Diagnosis, Treatment, and Long-Term Management of Kawasaki Disease: A Scientific Statement From the American Heart Association. Circulation, 2017.'],
  },
  {
    key: 'sens-espec', area: 'preventiva', topic: 'Bioestatística', difficulty: 'media',
    stem: 'Um teste diagnóstico foi aplicado a 200 pessoas: entre 100 doentes, 80 tiveram resultado positivo; entre 100 não doentes, 90 tiveram resultado negativo. A sensibilidade e a especificidade do teste são, respectivamente:',
    options: ['80% e 90%.', '90% e 80%.', '80% e 10%.', '88,9% e 81,8%.', '20% e 10%.'],
    correct: 'A',
    text: 'Sensibilidade = verdadeiros positivos ÷ doentes = 80/100 = 80%. Especificidade = verdadeiros negativos ÷ não doentes = 90/100 = 90%.',
    perOption: {
      A: 'Correta: S = 80/100; E = 90/100.',
      B: 'Incorreta: valores invertidos.',
      C: 'Incorreta: 10% é a taxa de falso-positivos (1 − especificidade).',
      D: 'Incorreta: são os valores preditivos: VPP = 80/90 = 88,9% e VPN = 90/110 = 81,8%.',
      E: 'Incorreta: 20% e 10% são as taxas de falso-negativos e falso-positivos.',
    },
  },
  {
    key: 'prev-quaternaria', area: 'preventiva', topic: 'Atenção primária', difficulty: 'facil',
    stem: 'Na atenção primária, a ação de identificar pessoas em risco de sobremedicalização e protegê-las de intervenções desnecessárias ou potencialmente danosas corresponde à prevenção:',
    options: ['Primária.', 'Secundária.', 'Terciária.', 'Quaternária.', 'Primordial.'],
    correct: 'D',
    text: 'A prevenção quaternária (conceito proposto por Marc Jamoulle) visa evitar iatrogenia e excesso de intervenções médicas, oferecendo alternativas eticamente aceitáveis.',
    perOption: {
      A: 'Incorreta: primária atua antes da doença (promoção e proteção específica, p. ex., vacinação).',
      B: 'Incorreta: secundária é diagnóstico precoce e tratamento oportuno (p. ex., rastreamento).',
      C: 'Incorreta: terciária reduz sequelas e promove reabilitação.',
      D: 'Correta: prevenção quaternária = proteção contra a sobremedicalização.',
      E: 'Incorreta: primordial evita o surgimento de fatores de risco em nível populacional.',
    },
  },
  {
    key: 'caso-controle', area: 'preventiva', topic: 'Epidemiologia', difficulty: 'media',
    stem: 'Pesquisadores selecionaram 200 pacientes com câncer de pulmão e 400 pessoas sem a doença, e investigaram a exposição prévia ao tabagismo em ambos os grupos. O desenho do estudo e a medida de associação adequada são:',
    options: [
      'Coorte; risco relativo.',
      'Caso-controle; razão de chances (odds ratio).',
      'Transversal; razão de prevalências.',
      'Ensaio clínico; número necessário para tratar.',
      'Ecológico; coeficiente de correlação.',
    ],
    correct: 'B',
    text: 'O estudo parte do desfecho (doentes × não doentes) e olha para trás, para a exposição: é caso-controle. Como a proporção de doentes é definida pelo pesquisador, não se calcula incidência; a medida adequada é a odds ratio.',
    perOption: {
      A: 'Incorreta: a coorte parte da exposição e acompanha a incidência do desfecho.',
      B: 'Correta: seleção pelo desfecho → caso-controle → odds ratio.',
      C: 'Incorreta: o transversal mede exposição e desfecho ao mesmo tempo em uma amostra da população.',
      D: 'Incorreta: não há intervenção alocada pelo pesquisador.',
      E: 'Incorreta: o estudo ecológico usa dados agregados de populações, não indivíduos.',
    },
  },
  {
    key: 'sus-organizativos', area: 'preventiva', topic: 'SUS e políticas de saúde', difficulty: 'facil',
    stem: 'Na classificação didática dos princípios do SUS, assinale a alternativa que contém apenas princípios organizativos:',
    options: [
      'Universalidade, equidade e integralidade.',
      'Descentralização, regionalização/hierarquização e participação da comunidade.',
      'Universalidade, descentralização e integralidade.',
      'Equidade, participação da comunidade e universalidade.',
      'Integralidade, hierarquização e equidade.',
    ],
    correct: 'B',
    text: 'Didaticamente, universalidade, integralidade e equidade são chamados princípios doutrinários; descentralização, regionalização/hierarquização e participação da comunidade são organizativos. Essa divisão é uma convenção de ensino; a Lei 8.080/1990 (art. 7º) lista os princípios sem essa separação.',
    perOption: {
      A: 'Incorreta: são os três princípios doutrinários.',
      B: 'Correta: apenas organizativos.',
      C: 'Incorreta: mistura doutrinários (universalidade, integralidade) com organizativo.',
      D: 'Incorreta: equidade e universalidade são doutrinários.',
      E: 'Incorreta: integralidade e equidade são doutrinários.',
    },
    references: ['Brasil. Lei nº 8.080, de 19 de setembro de 1990.'],
  },
  {
    key: 'nnt', area: 'preventiva', topic: 'Medicina baseada em evidências', difficulty: 'media',
    stem: 'Em um ensaio clínico, o desfecho ocorreu em 20% dos pacientes do grupo controle e em 15% do grupo tratado. Qual é o número necessário para tratar (NNT) para evitar um desfecho?',
    options: ['5', '20', '25', '4', '0,05'],
    correct: 'B',
    text: 'Redução absoluta do risco (RAR) = 20% − 15% = 5% = 0,05. NNT = 1 ÷ RAR = 1 ÷ 0,05 = 20.',
    perOption: {
      A: 'Incorreta: 5 é a RAR expressa em pontos percentuais, não o NNT.',
      B: 'Correta: NNT = 1/0,05 = 20.',
      C: 'Incorreta: 25% é a redução relativa do risco (5/20).',
      D: 'Incorreta: 4 = 1/0,25, ou seja, usou-se a redução relativa em vez da absoluta.',
      E: 'Incorreta: 0,05 é a RAR, não o NNT.',
    },
  },
];

export async function installDemoPack() {
  const meta = await db.meta.get('demoVersion');
  if (meta?.value === DEMO_VERSION) return;
  const now = Date.now();
  const exam: Exam = {
    id: DEMO_EXAM_ID,
    institutionId: 'demo',
    boardId: null,
    processName: 'Pacote de demonstração (questões autorais)',
    year: 2026,
    examType: null,
    sourceType: 'demonstracao',
    sourceUrl: null,
    sourceNote: 'Questões escritas para demonstrar o aplicativo. Não são de provas de residência.',
    answerKeyStatus: 'definitivo',
    createdAt: now,
    updatedAt: now,
  };
  const letters: Letter[] = ['A', 'B', 'C', 'D', 'E'];
  const questions: Question[] = DEMO.map((d, i) => {
    const options = d.options.map((text, j) => ({ letter: letters[j], text }));
    return {
      id: `demo-${d.key}`,
      examId: DEMO_EXAM_ID,
      institutionId: 'demo',
      year: 2026,
      number: i + 1,
      stem: d.stem,
      options,
      correct: d.correct,
      annulled: false,
      area: d.area,
      topic: d.topic,
      subtopic: null,
      difficulty: d.difficulty,
      origin: 'demonstracao',
      reference: `Demonstração nº ${i + 1} — questão autoral, não pertence a nenhuma prova`,
      imageIds: [],
      commentary: { author: AUTHOR, text: d.text, perOption: d.perOption, references: d.references ?? [] },
      contentHash: contentHash(d.stem, options),
      status: 'publicada',
      createdAt: now,
      updatedAt: now,
    };
  });
  await db.transaction('rw', [db.exams, db.questions, db.meta], async () => {
    await db.exams.put(exam);
    await db.questions.bulkPut(questions);
    await db.meta.put({ key: 'demoVersion', value: DEMO_VERSION });
  });
}

export const DEMO_COUNT = DEMO.length;
