/* Portal de Despesas | países, estados e região da diária.
   Cidades do Brasil vêm na hora do IBGE (servicodados.ibge.gov.br). Nos outros países a cidade é digitada. */
(function (raiz) {
  'use strict';

  // ISO 3166-1 (sem territórios desabitados). O nome em português vem do próprio navegador.
  var CODIGOS = ('AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BY BZ ' +
    'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR ' +
    'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IQ IR IS IT JE JM JO JP KE KG KH ' +
    'KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW ' +
    'MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC ' +
    'SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA ' +
    'VC VE VG VI VN VU WF WS YE YT ZA ZM ZW').split(' ');

  // Primeiro na lista: Brasil e América do Sul, onde os técnicos mais viajam.
  var PRIMEIROS = ['BR', 'AR', 'BO', 'CL', 'CO', 'EC', 'PY', 'PE', 'UY', 'VE', 'MX', 'US'];

  // Região da diária pela planilha do financeiro: Brasil; América do Sul / África; EUA / Europa.
  // País fora destas listas (ex.: México, Ásia): a pessoa escolhe e confirma com o financeiro.
  var AMERICA_SUL = 'AR BO CL CO EC GY PY PE SR UY VE GF FK';
  var AFRICA = 'DZ AO BJ BW BF BI CV CM CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU YT MA MZ ' +
    'NA NE NG RE RW SH ST SN SC SL SO ZA SS SD TZ TG TN UG EH ZM ZW';
  var EUA_EUROPA = 'US AD AL AT AX BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ' +
    'ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM UA VA';
  var REGIAO = { BR: 'BR' };
  (AMERICA_SUL + ' ' + AFRICA).split(' ').forEach(function (c) { REGIAO[c] = 'AS'; });
  EUA_EUROPA.split(' ').forEach(function (c) { REGIAO[c] = 'EU'; });

  // Estados e províncias. Brasil usa a sigla como valor.
  var ESTADOS = {
    BR: [['AC', 'Acre'], ['AL', 'Alagoas'], ['AP', 'Amapá'], ['AM', 'Amazonas'], ['BA', 'Bahia'], ['CE', 'Ceará'], ['DF', 'Distrito Federal'],
      ['ES', 'Espírito Santo'], ['GO', 'Goiás'], ['MA', 'Maranhão'], ['MT', 'Mato Grosso'], ['MS', 'Mato Grosso do Sul'], ['MG', 'Minas Gerais'],
      ['PA', 'Pará'], ['PB', 'Paraíba'], ['PR', 'Paraná'], ['PE', 'Pernambuco'], ['PI', 'Piauí'], ['RJ', 'Rio de Janeiro'], ['RN', 'Rio Grande do Norte'],
      ['RS', 'Rio Grande do Sul'], ['RO', 'Rondônia'], ['RR', 'Roraima'], ['SC', 'Santa Catarina'], ['SP', 'São Paulo'], ['SE', 'Sergipe'], ['TO', 'Tocantins']],
    AR: 'Buenos Aires|Catamarca|Chaco|Chubut|Ciudad Autónoma de Buenos Aires|Córdoba|Corrientes|Entre Ríos|Formosa|Jujuy|La Pampa|La Rioja|Mendoza|Misiones|Neuquén|Río Negro|Salta|San Juan|San Luis|Santa Cruz|Santa Fe|Santiago del Estero|Tierra del Fuego|Tucumán',
    BO: 'Beni|Chuquisaca|Cochabamba|La Paz|Oruro|Pando|Potosí|Santa Cruz|Tarija',
    CL: 'Arica y Parinacota|Tarapacá|Antofagasta|Atacama|Coquimbo|Valparaíso|Región Metropolitana de Santiago|O’Higgins|Maule|Ñuble|Biobío|La Araucanía|Los Ríos|Los Lagos|Aysén|Magallanes',
    CO: 'Amazonas|Antioquia|Arauca|Atlántico|Bogotá D.C.|Bolívar|Boyacá|Caldas|Caquetá|Casanare|Cauca|Cesar|Chocó|Córdoba|Cundinamarca|Guainía|Guaviare|Huila|La Guajira|Magdalena|Meta|Nariño|Norte de Santander|Putumayo|Quindío|Risaralda|San Andrés y Providencia|Santander|Sucre|Tolima|Valle del Cauca|Vaupés|Vichada',
    EC: 'Azuay|Bolívar|Cañar|Carchi|Chimborazo|Cotopaxi|El Oro|Esmeraldas|Galápagos|Guayas|Imbabura|Loja|Los Ríos|Manabí|Morona Santiago|Napo|Orellana|Pastaza|Pichincha|Santa Elena|Santo Domingo de los Tsáchilas|Sucumbíos|Tungurahua|Zamora Chinchipe',
    PY: 'Asunción|Alto Paraguay|Alto Paraná|Amambay|Boquerón|Caaguazú|Caazapá|Canindeyú|Central|Concepción|Cordillera|Guairá|Itapúa|Misiones|Ñeembucú|Paraguarí|Presidente Hayes|San Pedro',
    PE: 'Amazonas|Áncash|Apurímac|Arequipa|Ayacucho|Cajamarca|Callao|Cusco|Huancavelica|Huánuco|Ica|Junín|La Libertad|Lambayeque|Lima|Lima Metropolitana|Loreto|Madre de Dios|Moquegua|Pasco|Piura|Puno|San Martín|Tacna|Tumbes|Ucayali',
    UY: 'Artigas|Canelones|Cerro Largo|Colonia|Durazno|Flores|Florida|Lavalleja|Maldonado|Montevideo|Paysandú|Río Negro|Rivera|Rocha|Salto|San José|Soriano|Tacuarembó|Treinta y Tres',
    VE: 'Amazonas|Anzoátegui|Apure|Aragua|Barinas|Bolívar|Carabobo|Cojedes|Delta Amacuro|Dependencias Federales|Distrito Capital|Falcón|Guárico|La Guaira|Lara|Mérida|Miranda|Monagas|Nueva Esparta|Portuguesa|Sucre|Táchira|Trujillo|Yaracuy|Zulia',
    MX: 'Aguascalientes|Baja California|Baja California Sur|Campeche|Chiapas|Chihuahua|Ciudad de México|Coahuila|Colima|Durango|Estado de México|Guanajuato|Guerrero|Hidalgo|Jalisco|Michoacán|Morelos|Nayarit|Nuevo León|Oaxaca|Puebla|Querétaro|Quintana Roo|San Luis Potosí|Sinaloa|Sonora|Tabasco|Tamaulipas|Tlaxcala|Veracruz|Yucatán|Zacatecas',
    US: 'Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|District of Columbia|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming'
  };
  Object.keys(ESTADOS).forEach(function (k) {
    if (typeof ESTADOS[k] === 'string') ESTADOS[k] = ESTADOS[k].split('|').map(function (n) { return [n, n]; });
  });

  var nomes = null;
  try { nomes = new Intl.DisplayNames(['pt-BR'], { type: 'region' }); } catch (e) { nomes = null; }
  function nomePais(c) {
    if (!c) return '';
    try { return (nomes && nomes.of(c)) || c; } catch (e) { return c; }
  }
  var ordem = function (a, b) { return a.nome.localeCompare(b.nome, 'pt-BR'); };
  function paises() {
    var prim = PRIMEIROS.map(function (c) { return { c: c, nome: nomePais(c) }; });
    var resto = CODIGOS.filter(function (c) { return PRIMEIROS.indexOf(c) < 0; }).map(function (c) { return { c: c, nome: nomePais(c) }; }).sort(ordem);
    return { primeiros: prim, todos: resto };
  }
  function nomeEstado(pais, valor) {
    var l = ESTADOS[pais] || [];
    for (var i = 0; i < l.length; i++) if (l[i][0] === valor) return l[i][1];
    return valor || '';
  }
  // Texto do destino usado no título, na lista e no e-mail.
  function textoDestino(rel) {
    if (!rel || !rel.cidade) return (rel && rel.destino) || '';
    if (rel.pais === 'BR') return rel.cidade + (rel.estado ? ' - ' + rel.estado : '');
    return rel.cidade + ', ' + nomePais(rel.pais);
  }

  raiz.DespesasLocais = { REGIAO: REGIAO, ESTADOS: ESTADOS, nomePais: nomePais, paises: paises, nomeEstado: nomeEstado, textoDestino: textoDestino };
})(typeof window !== 'undefined' ? window : globalThis);
