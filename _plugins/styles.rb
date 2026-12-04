# frozen_string_literal: true

# 「更多风格 / More styles」 across every look of the blog (_data/styles.yml).
# 1. Only styles that exist in this build stay in site.data['styles'], so the registry can list a
#    style before its branch is merged, and the menu never links to a missing page.
# 2. A page that belongs to a style (its url is under the style's `url`) but has no 「更多风格」 button
#    of its own (no data-qlog-styles in its HTML) gets the floating one, _includes/style-switch.html,
#    before </body>. So a new style is switchable without touching its layouts.
module Qlog
  class StylesRegistry < Jekyll::Generator
    safe true
    priority :lowest

    def generate(site)
      urls = site.pages.map(&:url)
      site.data['styles'] = Array(site.data['styles']).select { |style| urls.include?(style['url']) }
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
