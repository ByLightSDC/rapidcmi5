/**
 * Drives the course editor of an old release through its own interface.
 * The releases share most labels, so one driver serves them all. Where a label
 * changed, the pattern accepts both forms.
 */
export class Editor {
  /** @param {import('playwright').Page} page */
  constructor(page) {
    this.page = page;
    this.rich = page
      .getByRole('textbox', { name: 'editable markdown' })
      .first();
    // Code blocks in the rich view use the same class as the source view.
    this.source = page.locator('.cm-content:not([data-lexical-editor] *)');
    this.dialog = page.getByRole('dialog').last();
  }

  button(name) {
    return this.page.getByRole('button', { name, exact: true }).first();
  }

  field(name) {
    return this.page.getByTestId(`field-${name}`).last();
  }

  async submit() {
    const submit = this.page.getByTestId('submit-button');
    await submit.click();
    await submit.waitFor({ state: 'detached', timeout: 15_000 });
  }

  async createProject(name) {
    await this.page.getByTestId('create-repo-button').first().click();
    await this.field('repoDirName').fill(name);
    await this.field('repoBranch').fill('main');
    if (!(await this.field('authorName').isVisible())) {
      await this.page.getByTestId('view-expand').first().click();
    }
    await this.field('authorName').fill('Fixture Author');
    await this.field('authorEmail').fill('author@example.com');
    await this.submit();
    await this.page
      .getByTestId('create-course-button')
      .first()
      .waitFor({ timeout: 15_000 });
  }

  async createCourse(name, lesson) {
    await this.page.getByTestId('create-course-button').first().click();
    await this.field('courseName').fill(name);
    await this.field('courseId').fill(`https://example.com/courses/${name}`);
    await this.field('courseDescription').fill(`Invented course ${name}.`);
    await this.field('firstAuName').fill(lesson);
    await this.submit();
    await this.rich.waitFor({ timeout: 15_000 });
  }

  async addLesson(name) {
    await this.page
      .getByRole('button', { name: /^create(-| new )lesson$/ })
      .first()
      .click();
    await this.field('auName').fill(name);
    await this.submit();
  }

  /** Opens a slide by its title in a lesson that is given by its position. */
  async openSlide(title) {
    await this.page
      .getByRole('treeitem', { name: new RegExp(`^${title}\\b`) })
      .last()
      .click();
    await this.settled();
  }

  /** Waits until the slide that was asked for has replaced the last one. */
  async settled() {
    await this.page.waitForTimeout(500);
    await this.rich.or(this.source).first().waitFor();
  }

  async addSlide() {
    await this.button('Add Slide').click();
    await this.settled();
  }

  /** Replaces the text of the open slide in the Markdown view. */
  async writeSource(markdown) {
    if (!(await this.source.isVisible())) {
      await this.button('Edit Markdown').click();
    }
    await this.source.waitFor();
    await this.source.fill(markdown);
  }

  async showRich() {
    await this.button('Edit Rich Text').click();
    await this.rich.waitFor();
    await this.page.waitForTimeout(300);
  }

  /** Starts a slide with one line of text and puts the cursor at its end. */
  async startSlide(title) {
    await this.writeSource(`# ${title}\n\nStart here.\n`);
    await this.showRich();
    await this.toFirstLine();
  }

  async toFirstLine() {
    await this.rich.getByText('Start here.').click();
    // The editor reads the new selection a moment after the click.
    await this.page.waitForTimeout(150);
    await this.page.keyboard.press('End');
    await this.page.waitForTimeout(100);
  }

  async closeDrawers() {
    const close = this.page.getByRole('button', {
      name: /^Close (Block Library|Animation Library|(Course|Lesson) Appearance)$/,
    });
    for (const button of await close.all()) {
      if (await button.isVisible()) await button.click();
    }
    await this.page.waitForTimeout(300);
  }

  /** Inserts a block from the drawer, whose groups open on their own. */
  async insertFromLibrary(group, name) {
    await this.button('Block Library').click();
    const closed = this.page.getByText(`${group}...`, { exact: true });
    await this.page.getByText(group).first().waitFor();
    if (await closed.isVisible()) await closed.click();
    await this.button(name).click();
    await this.page.waitForTimeout(300);
  }

  async choose(name, option) {
    await this.page
      .locator(`input[name="${name}"]`)
      .last()
      .locator('xpath=..')
      .getByRole('combobox')
      .click();
    // An older release shows the stored value, a newer one shows words.
    const label = new RegExp(`^${option.replace(/[ -]/g, '[ -]?')}$`, 'i');
    await this.page.getByRole('option', { name: label }).click();
  }

  /** Uploads pictures to the lesson. The slide is written again afterwards. */
  async uploadImages(files) {
    for (const file of files) {
      await this.startSlide('Upload');
      await this.button('Insert Image').click();
      await this.dialog
        .locator('input[type=file]')
        .first()
        .setInputFiles(`/work/media/${file}`);
      await this.page.waitForTimeout(300);
      await this.dialog.getByRole('button', { name: 'insert' }).click();
      await this.dialog.waitFor({ state: 'detached', timeout: 15_000 });
    }
  }

  /** Sets the look of the course, or of the open lesson in older releases. */
  async setAppearance({ width, padding, text, activities }) {
    await this.page
      .getByRole('button', { name: /^(Course|Lesson) Appearance$/ })
      .first()
      .click();
    const groups = this.page
      .getByRole('group')
      .filter({ has: this.page.getByRole('button', { pressed: true }) });
    await groups.first().waitFor();
    for (const [index, name] of [width, padding, text, activities].entries()) {
      await groups
        .nth(index)
        .getByRole('button', { name, exact: true })
        .click();
    }
    await this.closeDrawers();
  }

  async setMoveOn(option) {
    await this.page
      .getByRole('button', { name: 'lesson options' })
      .first()
      .click();
    // The forms on the slide use the same words, and the menu comes last.
    await this.page
      .getByText('Move On Criteria', { exact: true })
      .last()
      .click();
    await this.dialog.getByRole('combobox').click();
    await this.page.getByRole('option', { name: option }).first().click();
    await this.dialog.getByRole('button', { name: 'Save' }).click();
    await this.dialog.waitFor({ state: 'detached' });
  }

  /** Goes back to a state from which the next slide can be made. */
  async recover() {
    const cancel = this.dialog.getByRole('button', { name: 'Cancel' });
    if (await cancel.isVisible()) await cancel.click();
    await this.page.keyboard.press('Escape');
    await this.closeDrawers();
    if (await this.source.isVisible()) await this.showRich();
  }

  async leaveProject() {
    await this.page.getByTestId('repo-selection-button').first().click();
    await this.page.getByTestId('create-repo-button').first().waitFor();
  }

  async openRecentProject() {
    await this.page
      .getByText(/^Last Accessed/)
      .first()
      .click();
    await this.rich.waitFor({ timeout: 15_000 });
  }

  /** Makes the editor write the slide again: types a character, removes it. */
  async touch() {
    await this.rich.getByRole('heading').first().click();
    await this.page.keyboard.press('End');
    await this.page.keyboard.type('x');
    await this.page.keyboard.press('Backspace');
    await this.page.waitForTimeout(200);
  }

  /** Saves every changed file to the project folder, without a commit. */
  async save() {
    await this.button('Save Files').click();
    await this.confirmSave();
  }

  async confirmSave() {
    const save = this.dialog.getByRole('button', { name: 'Save' });
    await this.dialog.getByRole('checkbox').first().uncheck();
    await save.click();
    await save.waitFor({ state: 'detached', timeout: 20_000 });
    await this.page.waitForTimeout(500);
  }

  /** Builds the package of the open course. The host decides where it goes. */
  async exportCourse() {
    await this.button('publish course').click();
    const download = this.dialog.getByRole('button', { name: 'Download' });
    const save = this.dialog.getByRole('button', { name: 'Save' });
    await download.or(save).waitFor();
    // The oldest release asks to save again right after a save.
    if (await save.isVisible()) {
      await this.confirmSave();
      await this.page.waitForTimeout(1000);
      if (!(await download.isVisible())) {
        await this.button('publish course').click();
        await download.waitFor();
      }
    }
    const register = this.dialog.getByRole('checkbox');
    if (await register.isVisible()) await register.uncheck();
    await download.click();
    // The oldest release writes the package and then still tries to register
    // the scenarios with a server, which cannot be reached from the sandbox.
    const failed = this.dialog.getByText('AxiosError: Network Error');
    for (let wait = 0; wait < 60; wait++) {
      if (!(await download.isVisible())) return;
      if (await failed.isVisible()) {
        await this.dialog.getByRole('button', { name: 'Cancel' }).click();
        await this.dialog.waitFor({ state: 'detached' });
        return;
      }
      await this.page.waitForTimeout(500);
    }
    throw new Error('The export did not finish.');
  }
}
