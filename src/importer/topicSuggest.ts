import type { AreaId } from '../domain/types';
import { normalizeText } from '../domain/util';

/**
 * Sugestão automática (heurística, por palavras-chave) de grande área e assunto.
 * É apenas uma sugestão para acelerar a revisão manual — o revisor confirma antes de publicar.
 */
const RULES: { area: AreaId; topic: string; words: string[] }[] = [
  { area: 'clinica', topic: 'Cardiologia', words: ['infarto', 'sindrome coronariana', 'insuficiencia cardiaca', 'fibrilacao atrial', 'endocardite', 'estenose aortica', 'hipertensao arterial sistemica', 'troponina', 'supradesnivelamento', 'flutter', 'pericardite', 'miocardite'] },
  { area: 'clinica', topic: 'Pneumologia', words: ['asma', 'dpoc', 'pneumonia', 'tromboembolismo pulmonar', 'derrame pleural', 'espirometria', 'bronquiectasia', 'nodulo pulmonar'] },
  { area: 'clinica', topic: 'Nefrologia', words: ['lesao renal aguda', 'doenca renal cronica', 'hiponatremia', 'hipernatremia', 'hipercalemia', 'hipocalemia', 'glomerulonefrite', 'sindrome nefrotica', 'sindrome nefritica', 'dialise', 'creatinina', 'acidose metabolica'] },
  { area: 'clinica', topic: 'Endocrinologia', words: ['diabetes', 'cetoacidose', 'hipotireoidismo', 'hipertireoidismo', 'tireoide', 'cushing', 'addison', 'insulina', 'hemoglobina glicada', 'feocromocitoma', 'hiperparatireoidismo'] },
  { area: 'clinica', topic: 'Gastroenterologia', words: ['hemorragia digestiva', 'doenca de crohn', 'retocolite', 'pancreatite', 'dispepsia', 'pylori', 'doenca celiaca', 'diarreia cronica'] },
  { area: 'clinica', topic: 'Hepatologia', words: ['cirrose', 'hepatite', 'ascite', 'encefalopatia hepatica', 'varizes esofagicas', 'peritonite bacteriana espontanea', 'hepatocarcinoma'] },
  { area: 'clinica', topic: 'Hematologia', words: ['anemia', 'leucemia', 'linfoma', 'mieloma', 'plaquetopenia', 'trombocitopenia', 'anticoagul', 'trombofilia', 'falciforme', 'hemofilia'] },
  { area: 'clinica', topic: 'Infectologia', words: ['hiv', 'aids', 'tuberculose', 'sifilis', 'dengue', 'sepse', 'meningite', 'malaria', 'leptospirose', 'chikungunya', 'antibiotico', 'endocardite infecciosa'] },
  { area: 'clinica', topic: 'Reumatologia', words: ['lupus', 'artrite reumatoide', 'gota', 'espondilite', 'vasculite', 'esclerose sistemica', 'fator reumatoide', 'fan '] },
  { area: 'clinica', topic: 'Neurologia', words: ['acidente vascular', 'avc', 'epilepsia', 'crise convulsiva', 'cefaleia', 'parkinson', 'demencia', 'esclerose multipla', 'guillain', 'miastenia'] },
  { area: 'clinica', topic: 'Psiquiatria', words: ['depressao', 'esquizofrenia', 'transtorno de ansiedade', 'bipolar', 'suicid', 'antipsicotico', 'antidepressivo', 'dependencia quimica'] },
  { area: 'clinica', topic: 'Dermatologia', words: ['psoriase', 'melanoma', 'dermatite', 'hanseniase', 'pênfigo', 'penfigo', 'urticaria'] },
  { area: 'cirurgia', topic: 'Trauma', words: ['atls', 'politraumatizado', 'trauma', 'glasgow', 'choque hemorragico', 'fast', 'pneumotorax hipertensivo', 'hemotorax', 'queimadura', 'colisao', 'atropelamento', 'ferimento por arma'] },
  { area: 'cirurgia', topic: 'Abdome agudo', words: ['apendicite', 'abdome agudo', 'obstrucao intestinal', 'diverticulite', 'volvo', 'perfuracao', 'isquemia mesenterica', 'mcburney', 'blumberg'] },
  { area: 'cirurgia', topic: 'Hérnias e parede abdominal', words: ['hernia inguinal', 'hernia femoral', 'hernia umbilical', 'hernia incisional', 'hesselbach', 'hernioplastia', 'herniorrafia'] },
  { area: 'cirurgia', topic: 'Cirurgia do aparelho digestivo', words: ['colecistite', 'colelitiase', 'coledocolitiase', 'colangite', 'acalasia', 'esofago', 'gastrectomia', 'cancer gastrico', 'refluxo gastroesofagico', 'bariatrica'] },
  { area: 'cirurgia', topic: 'Coloproctologia', words: ['hemorroida', 'fissura anal', 'fistula anal', 'cancer colorretal', 'colonoscopia', 'polipo'] },
  { area: 'cirurgia', topic: 'Cirurgia vascular', words: ['aneurisma de aorta', 'oclusao arterial', 'isquemia critica', 'varizes de membros', 'trombose venosa profunda', 'claudicacao'] },
  { area: 'cirurgia', topic: 'Urologia', words: ['litiase renal', 'calculo renal', 'prostata', 'hiperplasia prostatica', 'torcao testicular', 'hematuria', 'cancer de bexiga'] },
  { area: 'cirurgia', topic: 'Pré e pós-operatório', words: ['pos operatorio', 'pre operatorio', 'risco cirurgico', 'deiscencia', 'infeccao de sitio cirurgico', 'jejum pre'] },
  { area: 'cirurgia', topic: 'Ortopedia', words: ['fratura', 'luxacao', 'osteomielite', 'sindrome compartimental'] },
  { area: 'go', topic: 'Doenças hipertensivas na gestação', words: ['pre eclampsia', 'eclampsia', 'hellp', 'sulfato de magnesio', 'hipertensao gestacional'] },
  { area: 'go', topic: 'Diabetes gestacional', words: ['diabetes gestacional', 'totg', 'tolerancia a glicose'] },
  { area: 'go', topic: 'Hemorragias da gestação', words: ['placenta previa', 'descolamento prematuro', 'hemorragia pos parto', 'atonia uterina', 'gravidez ectopica', 'abortamento', 'mola hidatiforme', 'rotura uterina'] },
  { area: 'go', topic: 'Parto e puerpério', words: ['trabalho de parto', 'partograma', 'puerperio', 'puerpera', 'cesariana', 'distocia', 'apresentacao pelvica', 'mastite'] },
  { area: 'go', topic: 'Pré-natal', words: ['pre natal', 'gestante', 'idade gestacional', 'aloimunizacao', 'rh negativo', 'anti d', 'ultrassonografia obstetrica'] },
  { area: 'go', topic: 'Ginecologia endócrina', words: ['amenorreia', 'ovarios policisticos', 'sop', 'sangramento uterino anormal', 'hiperprolactinemia', 'infertilidade'] },
  { area: 'go', topic: 'Oncologia ginecológica', words: ['colo do utero', 'colpocitologia', 'papanicolau', 'nic', 'cancer de endometrio', 'cancer de ovario', 'hpv'] },
  { area: 'go', topic: 'Mastologia', words: ['mamografia', 'cancer de mama', 'nodulo mamario', 'bi rads', 'birads', 'fibroadenoma'] },
  { area: 'go', topic: 'Infecções genitais', words: ['vaginose', 'candidiase', 'tricomon', 'doenca inflamatoria pelvica', 'cervicite', 'corrimento vaginal'] },
  { area: 'go', topic: 'Planejamento familiar', words: ['contracepcao', 'anticoncepcional', 'diu', 'laqueadura', 'contraceptivo'] },
  { area: 'go', topic: 'Climatério', words: ['menopausa', 'climaterio', 'terapia hormonal', 'fogachos'] },
  { area: 'pediatria', topic: 'Neonatologia', words: ['recem nascido', 'neonat', 'apgar', 'ictericia neonatal', 'prematuro', 'sala de parto', 'teste do pezinho'] },
  { area: 'pediatria', topic: 'Imunizações', words: ['vacina', 'calendario vacinal', 'imunizacao', 'bcg', 'pentavalente'] },
  { area: 'pediatria', topic: 'Doenças exantemáticas', words: ['exantema', 'sarampo', 'rubeola', 'varicela', 'escarlatina', 'eritema infeccioso', 'exantema subito', 'koplik'] },
  { area: 'pediatria', topic: 'Infecções respiratórias', words: ['bronquiolite', 'otite media', 'faringoamigdalite', 'laringite', 'crupe', 'coqueluche'] },
  { area: 'pediatria', topic: 'Nutrição e aleitamento', words: ['aleitamento', 'amamentacao', 'desnutricao', 'introducao alimentar', 'formula infantil'] },
  { area: 'pediatria', topic: 'Crescimento e desenvolvimento', words: ['desenvolvimento neuropsicomotor', 'marcos do desenvolvimento', 'curva de crescimento', 'baixa estatura', 'puberdade precoce'] },
  { area: 'pediatria', topic: 'Gastroenterologia pediátrica', words: ['desidratacao', 'soro de reidratacao', 'diarreia aguda', 'invaginacao', 'estenose hipertrofica'] },
  { area: 'pediatria', topic: 'Cardiologia pediátrica', words: ['kawasaki', 'cardiopatia congenita', 'sopro inocente', 'tetralogia de fallot', 'comunicacao interventricular'] },
  { area: 'preventiva', topic: 'Bioestatística', words: ['sensibilidade', 'especificidade', 'valor preditivo', 'intervalo de confianca', 'valor de p', 'curva roc', 'razao de verossimilhanca'] },
  { area: 'preventiva', topic: 'Epidemiologia', words: ['incidencia', 'prevalencia', 'coorte', 'caso controle', 'estudo transversal', 'risco relativo', 'odds ratio', 'razao de chances', 'vies', 'confundimento'] },
  { area: 'preventiva', topic: 'Vigilância em saúde', words: ['notificacao compulsoria', 'vigilancia epidemiologica', 'surto', 'epidemia', 'vigilancia sanitaria'] },
  { area: 'preventiva', topic: 'SUS e políticas de saúde', words: ['sistema unico de saude', 'sus', 'lei 8 080', 'lei 8 142', 'controle social', 'conselho de saude', 'financiamento', 'regionalizacao'] },
  { area: 'preventiva', topic: 'Atenção primária', words: ['estrategia saude da familia', 'atencao primaria', 'atencao basica', 'agente comunitario', 'prevencao quaternaria', 'medicina de familia'] },
  { area: 'preventiva', topic: 'Medicina do trabalho', words: ['acidente de trabalho', 'doenca ocupacional', 'comunicacao de acidente', 'pneumoconiose', 'ler dort'] },
  { area: 'preventiva', topic: 'Ética médica', words: ['codigo de etica', 'sigilo medico', 'conselho federal de medicina', 'cfm', 'autonomia do paciente', 'consentimento'] },
  { area: 'preventiva', topic: 'Medicina baseada em evidências', words: ['numero necessario para tratar', 'nnt', 'ensaio clinico', 'metanalise', 'revisao sistematica', 'reducao absoluta do risco'] },
];

export interface TopicSuggestion {
  area: AreaId;
  topic: string;
  score: number;
}

export function suggestTopics(text: string, areaHint: AreaId | null = null, limit = 3): TopicSuggestion[] {
  const t = ' ' + normalizeText(text) + ' ';
  const out: TopicSuggestion[] = [];
  for (const r of RULES) {
    let score = 0;
    for (const w of r.words) {
      const needle = ' ' + normalizeText(w);
      if (t.includes(needle)) score += w.length > 6 ? 2 : 1;
    }
    if (score > 0) {
      if (areaHint && r.area === areaHint) score += 3;
      out.push({ area: r.area, topic: r.topic, score });
    }
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

export function suggestArea(text: string, areaHint: AreaId | null): AreaId | null {
  if (areaHint) return areaHint;
  return suggestTopics(text, null, 1)[0]?.area ?? null;
}
