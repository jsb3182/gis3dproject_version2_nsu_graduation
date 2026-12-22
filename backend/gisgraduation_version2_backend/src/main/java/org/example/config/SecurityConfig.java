package org.example.config;

import java.util.Arrays;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

@Configuration
public class SecurityConfig {
    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http,
            @Value("${app.allowed-origins:}") String origins) throws Exception {
        var cors = new CorsConfiguration();
        cors.setAllowedOrigins(Arrays.stream(origins.split(",")).map(String::trim)
                .filter(value -> !value.isEmpty() && !value.contains("*")).toList());
        cors.setAllowedMethods(List.of("GET", "POST", "PUT", "DELETE", "OPTIONS"));
        cors.setAllowedHeaders(List.of("Accept", "Content-Type", "X-CSRF-TOKEN"));
        cors.setAllowCredentials(true);
        var source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", cors);

        // 세션 로그인과 로그아웃도 Spring 기본 CSRF 보호를 사용한다.
        return http.cors(c -> c.configurationSource(source))
                .authorizeHttpRequests(auth -> auth
                    .requestMatchers(HttpMethod.GET, "/", "/index.html", "/shelter.svg",
                            "/assets/**", "/cesium/**", "/data/shelters.json", "/data/simulation.json",
                            "/data/network/**", "/data/WMTSCapabilities.xml").permitAll()
                    .requestMatchers(HttpMethod.GET, "/api/shelters/near", "/api/disaster",
                            "/api/members/session", "/api/members/csrf", "/api/posts", "/api/posts/*").permitAll()
                    .requestMatchers(HttpMethod.POST, "/api/members/signup").permitAll()
                    .requestMatchers("/error").permitAll()
                    .anyRequest().authenticated())
                .exceptionHandling(config -> config.authenticationEntryPoint(
                        (request, response, exception) -> response.sendError(401)))
                .formLogin(login -> login.loginProcessingUrl("/login")
                        .usernameParameter("loginId")
                        .successHandler((request, response, auth) -> response.setStatus(204))
                        .failureHandler((request, response, error) -> response.sendError(401))
                        .permitAll())
                .logout(logout -> logout.logoutUrl("/logout").invalidateHttpSession(true)
                        .logoutSuccessHandler((request, response, auth) -> response.setStatus(204)))
                .build();
    }
}
