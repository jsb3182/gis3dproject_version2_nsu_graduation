package com.study.domain.post;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public class PostRequest {
    @NotBlank @Size(max = 200)
    private String title;
    @NotBlank @Size(max = 10000)
    private String content;

    // 이전 화면의 요청도 받아들이되 저장할 때는 로그인 세션의 작성자만 사용한다.
    private Long writerId;

    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title == null ? null : title.strip(); }
    public String getContent() { return content; }
    public void setContent(String content) { this.content = content == null ? null : content.strip(); }
    public Long getWriterId() { return writerId; }
    public void setWriterId(Long writerId) { this.writerId = writerId; }
}
