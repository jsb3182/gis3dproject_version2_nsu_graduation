<?xml version="1.0" encoding="UTF-8"?>
<StyledLayerDescriptor version="1.0.0" xmlns="http://www.opengis.net/sld" xmlns:ogc="http://www.opengis.net/ogc">
  <NamedLayer>
    <Name>network</Name>
    <UserStyle>
      <Title>최근접 시설까지의 거리 계산 근거</Title>
      <FeatureTypeStyle>
        <Rule>
          <Name>도로망 근사</Name>
          <ogc:Filter><ogc:PropertyIsEqualTo>
            <ogc:PropertyName>road_approx</ogc:PropertyName><ogc:Literal>1</ogc:Literal>
          </ogc:PropertyIsEqualTo></ogc:Filter>
          <PolygonSymbolizer>
            <Fill><CssParameter name="fill">#156E92</CssParameter></Fill>
            <Stroke><CssParameter name="stroke">#FFFFFF</CssParameter><CssParameter name="stroke-width">0.6</CssParameter></Stroke>
          </PolygonSymbolizer>
        </Rule>
        <Rule>
          <Name>직선거리 보정</Name>
          <ogc:Filter><ogc:PropertyIsEqualTo>
            <ogc:PropertyName>road_approx</ogc:PropertyName><ogc:Literal>0</ogc:Literal>
          </ogc:PropertyIsEqualTo></ogc:Filter>
          <PolygonSymbolizer>
            <Fill><CssParameter name="fill">#BF641D</CssParameter></Fill>
            <Stroke><CssParameter name="stroke">#FFFFFF</CssParameter><CssParameter name="stroke-width">0.6</CssParameter></Stroke>
          </PolygonSymbolizer>
        </Rule>
      </FeatureTypeStyle>
    </UserStyle>
  </NamedLayer>
</StyledLayerDescriptor>
