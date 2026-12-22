package com.study.domain.post;

import com.study.domain.member.WriterGuard;
import java.time.LocalDateTime;
import java.util.List;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class PostService {
    private final PostRepository posts;

    public PostService(PostRepository posts) { this.posts = posts; }

    public record BoardPage(List<Post> items, boolean hasMore) {}

    @Transactional
    public Long savePost(PostRequest request) {
        return posts.save(new Post(request.getTitle(), request.getContent(), WriterGuard.currentId())).getId();
    }

    public List<Post> findAllPosts() { return posts.findAllByDeleteYnFalse(); }

    public BoardPage search(String query, int page) {
        if (page < 0 || page > 100000 || query.length() > 80)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        var result = posts.findByDeleteYnFalseAndTitleContainingIgnoreCase(query.strip(),
                PageRequest.of(page, 10, Sort.by(Sort.Direction.DESC, "id")));
        return new BoardPage(result.getContent(), result.hasNext());
    }

    private Post active(Long id) {
        return posts.findByIdAndDeleteYnFalse(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    @Transactional
    public Post findPostById(Long id) {
        if (posts.countView(id) == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return active(id);
    }

    @Transactional
    public Post updatePost(Long id, PostRequest params) {
        Post post = active(id);
        WriterGuard.requireOwner(post.getWriterId(), post.isDeleteYn());
        post.setTitle(params.getTitle());
        post.setContent(params.getContent());
        post.setModifiedDate(LocalDateTime.now());
        return post;
    }

    @Transactional
    public void deletePost(Long id) {
        Post post = active(id);
        WriterGuard.requireOwner(post.getWriterId(), post.isDeleteYn());
        post.setDeleteYn(true);
    }
}
