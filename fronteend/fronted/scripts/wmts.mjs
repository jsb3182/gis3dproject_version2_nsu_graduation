import assert from 'node:assert/strict'

// 이미 검증한 XYZ 타일을 GDAL 등 REST 방식 WMTS 클라이언트에도 제공한다.
export function describeTiles(extent, matrices, base, env) {
  const [west,south,east,north] = extent
  assert.ok(extent.length === 4 && extent.every(Number.isFinite) && west < east && south < north)
  assert.match(base, /^\/(?:[A-Za-z0-9_-]+\/)*$/)
  const owner = env.GITHUB_REPOSITORY_OWNER || 'jsb3182'
  assert.match(owner, /^[A-Za-z0-9-]+$/)
  const origin = env.PAGES_BASE ? `https://${owner}.github.io` :
    env.VITE_ATLAS_SPRING === 'same-origin' ? 'http://127.0.0.1:8092' : 'http://127.0.0.1:4173'
  const data = origin + base + 'data/'
  const limits = [], levels = []
  const halfWorld = Math.PI * 6378137
  for (const {z,minRow,maxRow,minCol,maxCol} of matrices) {
    const size = 2 ** z
    const scale = (2 * halfWorld) / (256 * size * 0.00028)
    limits.push(`        <TileMatrixLimits>
          <TileMatrix>${z}</TileMatrix>
          <MinTileRow>${minRow}</MinTileRow><MaxTileRow>${maxRow}</MaxTileRow>
          <MinTileCol>${minCol}</MinTileCol><MaxTileCol>${maxCol}</MaxTileCol>
        </TileMatrixLimits>`)
    levels.push(`      <TileMatrix>
        <ows:Identifier>${z}</ows:Identifier>
        <ScaleDenominator>${scale}</ScaleDenominator>
        <TopLeftCorner>-${halfWorld} ${halfWorld}</TopLeftCorner>
        <TileWidth>256</TileWidth><TileHeight>256</TileHeight>
        <MatrixWidth>${size}</MatrixWidth><MatrixHeight>${size}</MatrixHeight>
      </TileMatrix>`)
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<Capabilities xmlns="http://www.opengis.net/wmts/1.0"
  xmlns:ows="http://www.opengis.net/ows/1.1" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.0.0">
  <ows:ServiceIdentification>
    <ows:Title>대피지도 거리 계산 근거</ows:Title>
    <ows:ServiceType>OGC WMTS</ows:ServiceType>
    <ows:ServiceTypeVersion>1.0.0</ows:ServiceTypeVersion>
  </ows:ServiceIdentification>
  <Contents>
    <Layer>
      <ows:Title>천안·아산 거리 계산 근거</ows:Title>
      <ows:Abstract>파랑은 도로망 근사, 주황은 직선거리 보정입니다. 실제 대피 경로가 아닙니다.</ows:Abstract>
      <ows:WGS84BoundingBox>
        <ows:LowerCorner>${west} ${south}</ows:LowerCorner>
        <ows:UpperCorner>${east} ${north}</ows:UpperCorner>
      </ows:WGS84BoundingBox>
      <ows:Identifier>atlas:network</ows:Identifier>
      <Style isDefault="true"><ows:Identifier>default</ows:Identifier></Style>
      <Format>image/png</Format>
      <TileMatrixSetLink>
        <TileMatrixSet>WebMercatorQuad</TileMatrixSet>
        <TileMatrixSetLimits>
${limits.join('\n')}
        </TileMatrixSetLimits>
      </TileMatrixSetLink>
      <ResourceURL format="image/png" resourceType="tile"
        template="${data}network/{TileMatrix}/{TileCol}/{TileRow}.png"/>
    </Layer>
    <TileMatrixSet>
      <ows:Identifier>WebMercatorQuad</ows:Identifier>
      <ows:SupportedCRS>urn:ogc:def:crs:EPSG::3857</ows:SupportedCRS>
${levels.join('\n')}
    </TileMatrixSet>
  </Contents>
  <ServiceMetadataURL xlink:href="${data}WMTSCapabilities.xml"/>
</Capabilities>
`
}
