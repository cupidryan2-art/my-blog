# frozen_string_literal: true

# Editions look: one page per post at /editions<post.url>, laid out by _layouts/editions/post.html.
# The page only points at its post; the layout prints that post's already-rendered content
# (Jekyll renders collection documents before pages), so the text is converted exactly once.
# Canonical stays on the default post, and these copies stay out of the sitemap.
# Each post is also put into a chapter of _data/editions.yml (post.data['editions_chapter']).
module Qlog
  class EditionsPages < Jekyll::Generator
    safe true
    priority :low

    def generate(site)
      chapters = Array(site.data.dig('editions', 'chapters')).select { |c| c['categories'] }
      rest = chapters.find { |c| c['rest'] } || chapters.first
      site.posts.docs.each do |post|
        cats = Array(post.data['categories']).map(&:to_s)
        chapter = cats.lazy.map { |cat| chapters.find { |c| c['categories'].map(&:to_s).include?(cat) } }.find(&:itself) || rest
        post.data['editions_chapter'] = chapter && chapter['id']

        page = Jekyll::PageWithoutAFile.new(site, site.source, File.join('editions', Jekyll::URL.unescape_path(post.url)), 'index.html')
        page.content = ''
        page.data.merge!(
          'layout' => 'editions/post',
          'title' => post.data['title'],
          'description' => post.data['description'],
          'qlog_post_url' => post.url,
          'editions_chapter' => post.data['editions_chapter'],
          'sitemap' => false
        )
        site.pages << page
      end
    end
  end
end
