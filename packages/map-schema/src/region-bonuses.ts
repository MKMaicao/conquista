/**
 * Bônus oficial de tropas por região do mapa Clássico.
 *
 * Nenhum arquivo de content/maps/classic/ traz esse número (conquista-conexoes.json e os
 * .geojson só têm topologia/posições; conquista-regioes.geojson só mapeia id -> nome). Os
 * valores abaixo foram extraídos da própria arte oficial do mapa do jogo
 * (content/maps/classic/conquista-mapa-completo.svg/.png, rótulos "REGIÃO +N" desenhados ao
 * lado de cada região) — não são um cálculo nosso, são o dado oficial já aprovado do produto,
 * só que nunca chegou a existir como arquivo de dados. Isso não conta como "duplicar
 * territórios/conexões no código": território e conexão continuam vindo só dos arquivos.
 */
export const REGION_BONUSES: Readonly<Record<string, number>> = Object.freeze({
  north_core: 7, // América do Norte
  central_caribbean: 4, // América Central e Caribe
  south_america: 5, // América do Sul
  europe: 8, // Europa
  north_africa: 3, // África do Norte
  sub_africa: 4, // África Subsaariana
  asia_core: 8, // Ásia
  southeast_asia: 3, // Sudeste Asiático
  oceania: 3, // Oceania
  antarctica: 2, // Antártida
});
