import { act } from 'react-dom/test-utils'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { SocialPostPreviewSimulator } from './SocialPostPreviewSimulator'

afterEach(() => {
  document.body.innerHTML = ''
})

function findButton(label: RegExp) {
  return Array.from(document.querySelectorAll('button')).find(btn => label.test(btn.textContent ?? ''))
}

describe('SocialPostPreviewSimulator', () => {
  it('switches between IG Feed, IG Reels Safe Zones, and FB Desktop while validating preflight rules', async () => {
    const longCaption = 'A'.repeat(140) + ' #tag1 #tag2 #tag3 #tag4 #tag5 #tag6 #tag7 #tag8 #tag9 #tag10 #tag11'
    const root = createRoot(document.body.appendChild(document.createElement('div')))

    await act(async () => {
      root.render(
        <SocialPostPreviewSimulator
          mode="organic"
          profileName="Clínica YUX"
          profileHandle="clinicayux"
          format="carousel"
          caption={longCaption}
          firstComment="#saude #bemestar"
          mediaAssets={[
            { url: 'https://cdn.example.com/slide1.jpg', mediaType: 'image' },
            { url: 'https://cdn.example.com/slide2.jpg', mediaType: 'image' },
          ]}
        />,
      )
    })

    // Carousel counter + truncated caption "...mais" + first comment + hashtag warning
    expect(document.body.textContent).toContain('1/2')
    expect(document.body.textContent).toContain('...mais')
    expect(document.body.textContent).toContain('1º comentário:')
    expect(document.body.textContent).toContain('11 hashtags')

    // Switch to Reels 9:16 with Safe Zones
    await act(async () => {
      findButton(/IG Reels 9:16/i)?.click()
    })
    expect(document.querySelector('[aria-label="Grade de safe zones"]')).not.toBeNull()

    // Switch to FB Desktop
    await act(async () => {
      findButton(/FB Desktop/i)?.click()
    })
    expect(document.body.textContent).toContain('Desktop Web')
    expect(document.body.textContent).toContain('Clínica YUX')

    act(() => root.unmount())
  })

  it('renders Sponsored label and CTA button when reused in Ad mode', async () => {
    const root = createRoot(document.body.appendChild(document.createElement('div')))

    await act(async () => {
      root.render(
        <SocialPostPreviewSimulator
          mode="ad"
          profileName="Clínica YUX"
          profileHandle="clinicayux"
          caption="Agende seu diagnóstico hoje mesmo."
          adHeadline="Diagnóstico Gratuito"
          adCtaLabel="Enviar mensagem no WhatsApp"
          mediaAssets={[{ url: 'https://cdn.example.com/ad.jpg', mediaType: 'image' }]}
        />,
      )
    })

    expect(document.body.textContent).toContain('Patrocinado')
    expect(document.body.textContent).toContain('Enviar mensagem no WhatsApp')
    act(() => root.unmount())
  })
})
