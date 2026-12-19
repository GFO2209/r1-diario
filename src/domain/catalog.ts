import type { AreaId, Board, Institution, Region } from './types';

export const AREAS: { id: AreaId; label: string; short: string }[] = [
  { id: 'clinica', label: 'Clínica Médica', short: 'Clínica' },
  { id: 'cirurgia', label: 'Cirurgia Geral', short: 'Cirurgia' },
  { id: 'go', label: 'Ginecologia e Obstetrícia', short: 'GO' },
  { id: 'pediatria', label: 'Pediatria', short: 'Pediatria' },
  { id: 'preventiva', label: 'Medicina Preventiva e Social / Saúde Coletiva', short: 'Preventiva' },
];

export const areaLabel = (id: AreaId | null | undefined, short = false): string => {
  const a = AREAS.find((x) => x.id === id);
  if (!a) return 'Área não classificada';
  return short ? a.short : a.label;
};

/**
 * Lista inicial pedida pelo usuário. Aqui ficam apenas instituições e processos seletivos;
 * a banca organizadora é informada em cada prova (Exam.boardId), porque muda entre anos.
 * Siglas sem expansão confirmada (ICC, SAFE) ficam como estão, sem região inventada.
 */
export const DEFAULT_INSTITUTIONS: Institution[] = [
  { id: 'enare', shortName: 'ENARE', name: 'ENARE — Exame Nacional de Residência (EBSERH)', kind: 'processo_unificado', uf: null, region: 'Nacional' },
  { id: 'enamed', shortName: 'ENAMED', name: 'ENAMED — Exame Nacional de Avaliação da Formação Médica (INEP)', kind: 'exame_nacional', uf: null, region: 'Nacional' },
  { id: 'usp-sp', shortName: 'USP-SP', name: 'USP — Faculdade de Medicina / HC-FMUSP (São Paulo)', kind: 'instituicao', uf: 'SP', region: 'Sudeste' },
  { id: 'unifesp', shortName: 'UNIFESP', name: 'UNIFESP — Universidade Federal de São Paulo', kind: 'instituicao', uf: 'SP', region: 'Sudeste' },
  { id: 'iamspe', shortName: 'IAMSPE', name: 'IAMSPE — Hospital do Servidor Público Estadual', kind: 'instituicao', uf: 'SP', region: 'Sudeste' },
  { id: 'santa-casa-sp', shortName: 'Santa Casa SP', name: 'Santa Casa de São Paulo', kind: 'instituicao', uf: 'SP', region: 'Sudeste' },
  { id: 'einstein', shortName: 'Einstein', name: 'Hospital Israelita Albert Einstein', kind: 'instituicao', uf: 'SP', region: 'Sudeste' },
  { id: 'sirio', shortName: 'Sírio-Libanês', name: 'Hospital Sírio-Libanês', kind: 'instituicao', uf: 'SP', region: 'Sudeste' },
  { id: 'sus-sp', shortName: 'SUS-SP', name: 'SUS-SP — Processo seletivo unificado do estado de São Paulo', kind: 'processo_unificado', uf: 'SP', region: 'Sudeste' },
  { id: 'unicamp', shortName: 'UNICAMP', name: 'UNICAMP — Universidade Estadual de Campinas', kind: 'instituicao', uf: 'SP', region: 'Sudeste' },
  { id: 'unesp', shortName: 'UNESP', name: 'UNESP — Universidade Estadual Paulista', kind: 'instituicao', uf: 'SP', region: 'Sudeste' },
  { id: 'psu-mg', shortName: 'PSU-MG', name: 'PSU-MG — Processo seletivo unificado de Minas Gerais', kind: 'processo_unificado', uf: 'MG', region: 'Sudeste' },
  { id: 'ufmg', shortName: 'UFMG', name: 'UFMG — Universidade Federal de Minas Gerais', kind: 'instituicao', uf: 'MG', region: 'Sudeste' },
  { id: 'ufrj', shortName: 'UFRJ', name: 'UFRJ — Universidade Federal do Rio de Janeiro', kind: 'instituicao', uf: 'RJ', region: 'Sudeste' },
  { id: 'uerj', shortName: 'UERJ', name: 'UERJ — Universidade do Estado do Rio de Janeiro', kind: 'instituicao', uf: 'RJ', region: 'Sudeste' },
  { id: 'ufc', shortName: 'UFC', name: 'UFC — Universidade Federal do Ceará', kind: 'instituicao', uf: 'CE', region: 'Nordeste' },
  { id: 'icc', shortName: 'ICC', name: 'ICC', kind: 'instituicao', uf: null, region: 'Não informada', note: 'Sigla mantida como informada; edite para completar nome e UF.' },
  { id: 'safe', shortName: 'SAFE', name: 'SAFE', kind: 'instituicao', uf: null, region: 'Não informada', note: 'Sigla mantida como informada; edite para completar nome e UF.' },
];

/** Exclusivo do pacote de demonstração: nunca é uma instituição real. */
export const DEMO_INSTITUTION: Institution = {
  id: 'demo',
  shortName: 'Demonstração',
  name: 'Questões autorais de demonstração (não são de provas)',
  kind: 'instituicao',
  uf: null,
  region: 'Não informada',
};

/** Bancas organizadoras comuns. Não há vínculo fixo com instituições. */
export const DEFAULT_BOARDS: Board[] = [
  { id: 'fuvest', name: 'FUVEST' },
  { id: 'vunesp', name: 'VUNESP', fullName: 'Fundação para o Vestibular da UNESP' },
  { id: 'fgv', name: 'FGV', fullName: 'Fundação Getulio Vargas' },
  { id: 'cebraspe', name: 'Cebraspe' },
  { id: 'ibfc', name: 'IBFC' },
  { id: 'aocp', name: 'Instituto AOCP' },
  { id: 'inep', name: 'INEP' },
  { id: 'fcc', name: 'FCC', fullName: 'Fundação Carlos Chagas' },
  { id: 'avancasp', name: 'Instituto Avança SP' },
  { id: 'cepuerj', name: 'CEPUERJ' },
  { id: 'iades', name: 'IADES' },
  { id: 'consulplan', name: 'Consulplan' },
  { id: 'propria', name: 'Comissão própria da instituição' },
];

export const REGION_ORDER: Region[] = ['Nacional', 'Sudeste', 'Sul', 'Nordeste', 'Norte', 'Centro-Oeste', 'Não informada'];

/** Taxonomia de assuntos por grande área (usada em filtros e na sugestão automática de assunto). */
export const TOPICS: Record<AreaId, string[]> = {
  clinica: [
    'Cardiologia', 'Pneumologia', 'Nefrologia', 'Endocrinologia', 'Gastroenterologia', 'Hepatologia',
    'Hematologia', 'Infectologia', 'Reumatologia', 'Neurologia', 'Psiquiatria', 'Dermatologia',
    'Medicina de Emergência', 'Oncologia', 'Geriatria',
  ],
  cirurgia: [
    'Trauma', 'Abdome agudo', 'Cirurgia do aparelho digestivo', 'Hérnias e parede abdominal',
    'Cirurgia vascular', 'Urologia', 'Cirurgia torácica', 'Coloproctologia', 'Cirurgia pediátrica',
    'Pré e pós-operatório', 'Ortopedia', 'Otorrinolaringologia', 'Oftalmologia', 'Anestesiologia',
  ],
  go: [
    'Pré-natal', 'Doenças hipertensivas na gestação', 'Diabetes gestacional', 'Parto e puerpério',
    'Hemorragias da gestação', 'Medicina fetal', 'Ginecologia endócrina', 'Oncologia ginecológica',
    'Mastologia', 'Infecções genitais', 'Planejamento familiar', 'Climatério',
  ],
  pediatria: [
    'Neonatologia', 'Crescimento e desenvolvimento', 'Imunizações', 'Doenças exantemáticas',
    'Infecções respiratórias', 'Emergências pediátricas', 'Nutrição e aleitamento',
    'Gastroenterologia pediátrica', 'Cardiologia pediátrica', 'Nefrologia pediátrica',
  ],
  preventiva: [
    'Epidemiologia', 'Bioestatística', 'Vigilância em saúde', 'SUS e políticas de saúde',
    'Atenção primária', 'Medicina do trabalho', 'Ética médica', 'Medicina baseada em evidências',
  ],
};

export const ALL_TOPICS = Object.entries(TOPICS).flatMap(([area, list]) => list.map((t) => ({ area: area as AreaId, topic: t })));

export const DIFFICULTY_LABEL = { facil: 'Fácil', media: 'Média', dificil: 'Difícil' } as const;

export const ORIGIN_LABEL = {
  oficial: 'Questão oficial',
  adaptada: 'Questão adaptada',
  nao_confirmada: 'Origem não confirmada',
  demonstracao: 'Demonstração (não oficial)',
} as const;
