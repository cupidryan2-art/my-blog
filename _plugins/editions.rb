# frozen_string_literal: true

# Editions look (冬 / Winter): one page per post at <path><post.url>, laid out by _layouts/editions/post.html
# (path comes from _data/editions.yml, /winter).
# The page only points at its post; the layout prints that post's already-rendered content
# (Jekyll renders collection documents before pages), so the text is converted exactly once.
# Canonical stays on the default post, and these copies stay out of the sitemap.
# Each post is also put into a chapter of _data/editions.yml (post.data['editions_chapter']).
#
# The look used to live at moved_from (/editions). Its home and every post copy there are kept as small
# pages that forward to the new address (_layouts/editions/moved.html), so old links keep working on any host.
module Qlog
  class EditionsPages < Jekyll::Generator
    safe true
    priority :low

    def generate(site)
      config = site.data['editions'] || {}
      base = config['path'].to_s
      old = config['moved_from'].to_s
      chapters = Array(config['chapters']).select { |c| c['categories'] }
      rest = chapters.find { |c| c['rest'] } || chapters.first
      site.pages << moved(site, old, '/', "#{base}/", config['season']) unless old.empty?
      site.posts.docs.each do |post|
        cats = Array(post.data['categories']).map(&:to_s)
        chapter = cats.lazy.map { |cat| chapters.find { |c| c['categories'].map(&:to_s).include?(cat) } }.find(&:itself) || rest
        post.data['editions_chapter'] = chapter && chapter['id']

        page = Jekyll::PageWithoutAFile.new(site, site.source, File.join(base.delete_prefix('/'), Jekyll::URL.unescape_path(post.url)), 'index.html')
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
        site.pages << moved(site, old, post.url, base + post.url, post.data['title']) unless old.empty?
      end
    end

    private

    # The page left at the old address: it only forwards to `to`.
    def moved(site, old, url, to, title)
      page = Jekyll::PageWithoutAFile.new(site, site.source, File.join(old.delete_prefix('/'), Jekyll::URL.unescape_path(url)), 'index.html')
      page.content = ''
      page.data.merge!('layout' => 'editions/moved', 'title' => title, 'moved_to' => to, 'sitemap' => false)
      page
    end
  end
end
