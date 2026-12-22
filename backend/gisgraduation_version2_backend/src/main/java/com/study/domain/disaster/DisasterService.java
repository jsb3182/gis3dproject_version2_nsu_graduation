package com.study.domain.disaster;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

@Service
public class DisasterService {
    private final RestClient client;
    private final String apiKey;

    public DisasterService(@Value("${safety.api.url}") String apiUrl,
                           @Value("${safety.api.key:}") String apiKey) {
        var http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
        var factory = new JdkClientHttpRequestFactory(http);
        factory.setReadTimeout(Duration.ofSeconds(10));
        client = RestClient.builder().baseUrl(apiUrl).requestFactory(factory).build();
        this.apiKey = apiKey;
    }

    public List<DisasterMessage.Item> getDisasterMessagesNow() {
        if (apiKey.isBlank()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        try {
            var response = client.get().uri(builder -> builder.queryParam("serviceKey", "{key}")
                    .queryParam("returnType", "json").queryParam("numOfRows", 100)
                    .queryParam("pageNo", 1).build(apiKey)).retrieve().body(DisasterMessage.class);
            if (response == null || response.getBody() == null || response.getBody().getItems() == null)
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY);
            return response.getBody().getItems();
        } catch (RestClientException e) {
            // 외부 요청 URI에는 서버 전용 키가 있으므로 예외 원문을 기록하지 않는다.
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY);
        }
    }
}
