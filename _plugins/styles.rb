# frozen_string_literal: true

# 「更多风格 / More styles」 across every look of the blog (_data/styles.yml).
# 1. Only styles that exist in this build stay in site.data['styles'], so the registry can list a
#    style before its branch is merged, and the menu never links to a missing page.
# 2. site.data['style_links'][<post url, unescaped>][<style id>] = where that post reads in that style:
#    the style's own page for it (`posts:`, only if that page exists), its reader (`reader:`), or the
#    style's home. _includes/style-menu.html reads it.
# 3. A page that belongs to a style (its url is under the style's `url`) but has no 「更多风格」 button
#    of its own (no data-qlog-styles in its HTML) gets the floating one, _includes/style-switch.html,
#    before </body>. So a new style is switchable without touching its layouts.
module Qlog
  class StylesRegistry < Jekyll::Generator
    safe true
    priority :lowest

    def generate(site)
      urls = site.pages.map { |page| plain(page.url) }
      styles = Array(site.data['styles']).select { |style| urls.include?(style['url']) }
      site.data['styles'] = styles
      site.data['style_links'] = site.posts.docs.to_h do |post|
        key = plain(post.url)
        [key, styles.to_h { |style| [style['id'], link(style, post, key, urls) || style['url']] }]
      end
    end

    private

    # Post urls come percent-escaped, hand-written permalinks do not: compare them unescaped.
    def plain(url)
      Jekyll::URL.unescape_path(url.to_s)
    end

    def link(style, post, key, urls)
      if style.key?('posts')
        copy = style['posts'].to_s + key
        copy if style['posts'].to_s.empty? || urls.include?(copy)
      elsif style['reader']
        style['reader'] + (style['reader_key'] == 'slug' ? key.split('/').last.to_s : post.date.dup.localtime.strftime('%Y%m%d%H%M'))
      end
    end
  end

  module StyleSwitch
    MARK = 'data-qlog-styles'
    TEMPLATE = '{% include style-switch.html current=qlog_style_id %}'

    def self.inject(page)
      return unless page.output_ext == '.html' && page.output.is_a?(String)
      return if page.output.include?(MARK)

      site = page.site
      style = Array(site.data['styles']).find { |s| s['url'] != '/' && page.url.start_with?(s['url']) }
      return unless style

      payload = site.site_payload
      payload['page'] = page.to_liquid
      payload['qlog_style_id'] = style['id']
      html = site.liquid_renderer.file('_plugins/styles.rb#switch').parse(TEMPLATE)
                 .render!(payload, registers: { site: site, page: payload['page'] })
      at = page.output.rindex('</body>')
      page.output = at ? page.output.dup.insert(at, html) : page.output + html
    end
  end
end

Jekyll::Hooks.register :pages, :post_render do |page|
  Qlog::StyleSwitch.inject(page)
end
