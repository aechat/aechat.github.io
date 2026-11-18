import pkg from "file-saver";

import React, {useCallback, useMemo, useState} from "react";

import {CloseRounded, UploadFileRounded} from "@mui/icons-material";

import {Divider, message, Modal, Select, Upload} from "antd";

import {RemoveScroll} from "react-remove-scroll";

import {useCloseAllModals} from "../../../hooks/useCloseAllModals";

import {useRipple} from "../../../hooks/useRipple";

import {formatBytes} from "../../../utilities/fileUtilities";

import {triggerHaptic, withSoftHaptic} from "../../../utilities/haptics";

import Addition from "../../content/Addition";

import modalStyles from "../../modals/Modal.module.scss";

import styles from "./Converter.module.scss";

import {
  downgradePrproj,
  getPrVersionLabel,
  ParsedPrprojInfo,
  parsePrprojHeader,
  PR_VERSION_SIGNATURES,
  PrInternalVersion,
  SUPPORTED_TARGET_PR_VERSIONS,
} from "./prprojDowngradeConfig";

const {saveAs} = pkg;

const toVersionCode = (major: number, minor = 0): number => major * 100 + minor;

const POINT_ONE_INTERNAL_VERSIONS: ReadonlySet<PrInternalVersion> = new Set([33, 35, 37]);

const getTargetVersionTuple = (internalVersion: PrInternalVersion): [number, number] => {
  const signature = PR_VERSION_SIGNATURES[internalVersion];

  if (!signature) {
    return [internalVersion, 0];
  }

  return POINT_ONE_INTERNAL_VERSIONS.has(internalVersion)
    ? [signature.major, 1]
    : [signature.major, 0];
};

const getPremiereAppName = (major?: number): string =>
  major !== undefined && major >= 26 ? "Adobe Premiere" : "Adobe Premiere Pro";

const PrprojDowngradeConverter: React.FC = () => {
  const [fileBuffer, setFileBuffer] = useState<ArrayBuffer | undefined>();

  const [originalFileName, setOriginalFileName] = useState<string>("");

  const [originalFileSize, setOriginalFileSize] = useState<number | undefined>();

  const [parsedInfo, setParsedInfo] = useState<ParsedPrprojInfo | undefined>();

  const [targetVersion, setTargetVersion] = useState<PrInternalVersion | undefined>();

  const [isIssuesModalOpen, setIsIssuesModalOpen] = useState(false);

  const ripple = useRipple<HTMLButtonElement>();

  const openIssuesModal = () => {
    triggerHaptic("selection");
    setIsIssuesModalOpen(true);
  };

  const closeIssuesModal = useCallback(() => {
    setIsIssuesModalOpen(false);
  }, []);

  useCloseAllModals(closeIssuesModal);

  const targetVersionOptions = useMemo(() => {
    if (!parsedInfo || parsedInfo.detectedVersion <= 0) {
      return [];
    }

    return SUPPORTED_TARGET_PR_VERSIONS.filter((version) =>
      parsedInfo.isHeaderModified
        ? version <= parsedInfo.detectedVersion
        : version < parsedInfo.detectedVersion
    ).map((version) => ({
      label: getPrVersionLabel(version),
      value: version,
    }));
  }, [parsedInfo]);

  const canHandleFileUpload = async (file: File): Promise<boolean> => {
    try {
      const buffer = await file.arrayBuffer();

      const bytes = new Uint8Array(buffer);

      const parseResult = parsePrprojHeader(bytes);

      if (parseResult.errorMessage || parseResult.detectedVersion <= 0) {
        message.error(
          parseResult.errorMessage || "Не удалось определить версию проекта!"
        );

        return false;
      }

      setFileBuffer(buffer);
      setOriginalFileName(file.name);
      setOriginalFileSize(file.size);
      setParsedInfo(parseResult);

      const availableTarget = SUPPORTED_TARGET_PR_VERSIONS.find(
        (version) => version < parseResult.detectedVersion
      );

      setTargetVersion(availableTarget);

      message.success(
        `Определена версия: ${getPremiereAppName(parseResult.detectedMajor)} ${parseResult.displayVersion} (${parseResult.yearLabel})`
      );
    } catch (error) {
      console.error("Ошибка при чтении файла проекта Premiere Pro:", error);
      message.error("Не удалось прочитать файл проекта!");
    }

    return false;
  };

  const handleVersionChange = (value: PrInternalVersion) => {
    triggerHaptic("selection");
    setTargetVersion(value);
  };

  const handleDownload = withSoftHaptic(() => {
    if (!targetVersion || !fileBuffer) {
      return;
    }

    const signature = PR_VERSION_SIGNATURES[targetVersion];

    if (!signature) {
      message.error("Сигнатура для выбранной версии не найдена!");

      return;
    }

    const baseName = originalFileName
      .replaceAll(/ \([^)]*\)/g, "")
      .replace(/\.prproj$/i, "");

    const convertedSuffix = ` (${signature.major}.x)`;

    const sourceBytes = new Uint8Array(fileBuffer);

    const modifiedBytes = downgradePrproj(sourceBytes, targetVersion);

    const blob = new Blob([new Uint8Array(modifiedBytes)], {
      type: "application/octet-stream",
    });

    saveAs(blob, `${baseName}${convertedSuffix}.prproj`);
    message.success("Файл проекта успешно преобразован!");
  });

  const handleReset = withSoftHaptic(() => {
    setFileBuffer(undefined);
    setOriginalFileName("");
    setOriginalFileSize(undefined);
    setParsedInfo(undefined);
    setTargetVersion(undefined);
  });

  const downloadButtonLabel = "Скачать преобразованный PRPROJ";

  const sourceVersionCode =
    parsedInfo?.detectedMajor === undefined
      ? undefined
      : toVersionCode(parsedInfo.detectedMajor, parsedInfo.detectedMinor ?? 99);

  const targetVersionCode = useMemo(() => {
    if (!targetVersion) {
      return;
    }

    const [major, minor] = getTargetVersionTuple(targetVersion);

    return toVersionCode(major, minor);
  }, [targetVersion]);

  const isFeatureAffected = (minMajor: number, minMinor = 0): boolean => {
    const featureCode = toVersionCode(minMajor, minMinor);

    if (sourceVersionCode !== undefined && featureCode > sourceVersionCode) {
      return false;
    }

    if (targetVersionCode !== undefined && targetVersionCode >= featureCode) {
      return false;
    }

    return true;
  };

  const hasVisibleItem = (...versions: [number, number][]): boolean =>
    versions.some(([major, minor]) => isFeatureAffected(major, minor));

  return (
    <>
      <div className={styles["converter"]}>
        <div onMouseDown={() => triggerHaptic("selection")}>
          <Upload.Dragger
            accept=".prproj"
            beforeUpload={canHandleFileUpload}
            className={styles["converter-dragger"]}
            name="file"
            showUploadList={false}
          >
            <div className={styles["converter-dragger-content"]}>
              <UploadFileRounded />
              <span className={styles["converter-dragger-text"]}>
                Перетащите файл проекта формата PRPROJ в это поле или нажмите для выбора
                файла
              </span>
            </div>
          </Upload.Dragger>
        </div>
        <p className={styles["converter-info-text"]}>
          Конвертация происходит локально на вашем устройстве, качественный результат не
          гарантируется.
          {parsedInfo && (
            <>
              <br />
              Файл: <b>{originalFileName}</b>
              {originalFileSize ? ` (${formatBytes(originalFileSize)})` : ""} — версия{" "}
              <b>
                {getPremiereAppName(parsedInfo.detectedMajor)} {parsedInfo.displayVersion}{" "}
                ({parsedInfo.yearLabel})
              </b>
              {parsedInfo.buildVersion ? ` [${parsedInfo.buildVersion}]` : ""}
              {parsedInfo.isHeaderModified
                ? ` (заголовок был изменен до v${parsedInfo.headerVersion})`
                : ""}
              {targetVersionOptions.length === 0 && (
                <>
                  <br />
                  Дальнейшее понижение версии недоступно: компонент поддерживает
                  конвертацию проектов только до версии 11.X (CC 2017).
                </>
              )}
            </>
          )}
        </p>
        {parsedInfo && targetVersionOptions.length > 0 && (
          <div className={styles["converter-target-select"]}>
            <div className={styles["converter-target-select-header"]}>
              <span className={styles["converter-target-select-title"]}>
                Целевая версия проекта
              </span>
            </div>
            <Select
              className={styles["converter-target-select-control"]}
              options={targetVersionOptions}
              value={targetVersion}
              onChange={handleVersionChange}
            />
          </div>
        )}
        {parsedInfo && (
          <div className={modalStyles["modal-controls-group"]}>
            <button
              className={`${modalStyles["modal-controls-option"]} ${styles["converter-reset-desaturated"]}`}
              onClick={handleReset}
              onMouseDown={ripple.onMouseDown}
            >
              Сбросить
            </button>
            {targetVersion && (
              <button
                className={`${modalStyles["modal-controls-option"]} ${styles["converter-button-action"]}`}
                onClick={handleDownload}
                onMouseDown={ripple.onMouseDown}
              >
                {downloadButtonLabel}
              </button>
            )}
          </div>
        )}
        <Modal
          centered
          destroyOnHidden
          closeIcon={false}
          footer={<></>}
          open={isIssuesModalOpen}
          width={580}
          onCancel={closeIssuesModal}
        >
          <RemoveScroll enabled={isIssuesModalOpen}>
            <div className={modalStyles["modal"]}>
              <div className={modalStyles["modal-header"]}>
                <div className={modalStyles["modal-header-title"]}>
                  Возможные проблемы совместимости
                </div>
                <button
                  className={modalStyles["modal-header-button"]}
                  onClick={closeIssuesModal}
                  onMouseDown={ripple.onMouseDown}
                >
                  <CloseRounded />
                </button>
              </div>
              <div className={modalStyles["modal-content"]}>
                <Addition type="warning">
                  <ul>
                    <li>
                      Данный список возможных проблем сгенерирован на основе{" "}
                      <a href="https://helpx.adobe.com/premiere-pro/using/whats-new.html">
                        патч-ноутов
                      </a>{" "}
                      релизов <mark className="app">Adobe Premiere</mark> и может
                      содержать неточности.{" "}
                      <em className="article-note-muted">
                        Ибо у меня нет желания досканально проверять каждую фичу после
                        понижении версии.
                      </em>
                    </li>
                    <li>
                      Конвертация затрагивает структуру проекта, но функционал сторонних
                      эффектов по типу <mark className="plugin">Red Giant Universe</mark>,{" "}
                      <mark className="plugin">Boris FX Sapphire</mark>,{" "}
                      <mark className="plugin">Boris FX Continuum</mark> или{" "}
                      <mark className="plugin">FilmConvert</mark> не затрагивается. Чтобы
                      эффекты корректно работали, в целевой старой версии должны быть
                      установлены совместимые сборки этих же плагинов. При этом не
                      гарантируется, что эффекты или параметры из новых версий плагинов
                      будут работать корректно со старыми.
                    </li>
                    <li>
                      В отличие от <mark className="app">Adobe After Effects</mark>, в{" "}
                      <mark className="app">Adobe Premiere</mark> никогда не было
                      встроенного сохранения в старую версию — официальная документация
                      фиксирует только одностороннюю совместимость.
                    </li>
                    <li>
                      Функции, добавленные в новых версиях программы, игнорируются старой
                      версией, а при откате через несколько поколений суммируются
                      ограничения всех промежуточных релизов. После конвертации тщательно
                      проверяйте секвенции вручную.
                    </li>
                  </ul>
                </Addition>
                {hasVisibleItem([27, 0]) && (
                  <>
                    <Divider>27.X (2027)</Divider>
                    <ul>
                      <li>
                        Полноценное рабочее пространство цветокоррекции{" "}
                        <mark className="select">«Color Mode»</mark> с операциями{" "}
                        <mark className="select">«Adjust»</mark>,{" "}
                        <mark className="select">«Style»</mark> и секвенционными грейдами{" "}
                        <a href="https://helpx.adobe.com/premiere/desktop/correct-color/color-mode-fundamentals/color-mode-basics.html">
                          появилось
                        </a>{" "}
                        в <mark className="version">27.0 (2027)</mark>. В{" "}
                        <mark className="version">26.5 (2026)</mark> и ниже грейды из
                        нового пространства пропадут.
                      </li>
                      <li>
                        Маски выделения по оттенку, насыщенности и яркости{" "}
                        <mark className="select">«HSL Masking»</mark> появились в{" "}
                        <mark className="version">27.0 (2027)</mark>. В{" "}
                        <mark className="version">26.X (2026)</mark> и ниже они не
                        поддерживаются.
                      </li>
                      <li>
                        Новые и переименованные видеоэффекты{" "}
                        <mark className="plugin">Bevel Alpha</mark>,{" "}
                        <mark className="plugin">Bevel &amp; Emboss</mark>,{" "}
                        <mark className="plugin">Posterize</mark>,{" "}
                        <mark className="plugin">Radial Blur</mark>,{" "}
                        <mark className="plugin">Zoom Blur</mark>,{" "}
                        <mark className="plugin">Motion Tile</mark> и{" "}
                        <mark className="plugin">Color Mixer</mark>{" "}
                        <a href="https://helpx.adobe.com/premiere/desktop/add-video-effects/effects-and-transitions-library/list-of-effects-and-transitions.html">
                          добавлены
                        </a>{" "}
                        в <mark className="version">27.0 (2027)</mark>. В{" "}
                        <mark className="version">26.5 (2026)</mark> и ниже они выдадут{" "}
                        <mark className="warning">«Missing Effect»</mark>.
                      </li>
                      <li>
                        Генеративные инструменты{" "}
                        <mark className="select">«Generate Image»</mark>,{" "}
                        <mark className="select">«Generate Music»</mark>,{" "}
                        <mark className="select">«Generate Soundscape»</mark>,{" "}
                        <mark className="select">«Generative Extend»</mark> на хендлах
                        переходов и <mark className="term">Separate Crosstalk</mark>{" "}
                        появились в <mark className="version">27.0 (2027)</mark>. В{" "}
                        <mark className="version">26.5 (2026)</mark> и ниже готовые
                        фрагменты сохранятся только как обычные просчитанные медиафайлы
                        без возможности перегенерации.
                      </li>
                      <li>
                        Новые алгоритмы растяжения звука в{" "}
                        <mark className="select">«Speed/Duration»</mark> и автообновляемый{" "}
                        <mark className="select">«Auto-Ducking»</mark> появились в{" "}
                        <mark className="version">27.0 (2027)</mark>. В{" "}
                        <mark className="version">26.X (2026)</mark> и ниже звук может
                        пересчитаться старым алгоритмом и автоматическое обновление
                        ключевых кадров перестанет работать.
                      </li>
                      <li>
                        Поддержка формата <mark className="video">Sony FX5 X-OCN</mark>{" "}
                        добавлена в <mark className="version">27.0 (2027)</mark>. В{" "}
                        <mark className="version">26.X (2026)</mark> и ниже такие
                        исходники не откроются и уйдут в{" "}
                        <mark className="warning">«Media Offline»</mark>.
                      </li>
                    </ul>
                  </>
                )}
                {hasVisibleItem([26, 5], [26, 3], [26, 2], [26, 0]) && (
                  <>
                    <Divider>26.X (2026)</Divider>
                    <ul>
                      {isFeatureAffected(26, 5) && (
                        <>
                          <li>
                            Обновлённые параметры эффектов{" "}
                            <mark className="plugin">Lens Flare</mark>,{" "}
                            <mark className="plugin">Twirl</mark> и{" "}
                            <mark className="plugin">Mosaic</mark> вышли в{" "}
                            <mark className="version">26.5 (2026)</mark>. В{" "}
                            <mark className="version">26.3 (2026)</mark> и ниже новые
                            настройки пропадут.
                          </li>
                          <li>
                            Поддержка форматов <mark className="video">ARRICORE</mark> и
                            камер <mark className="video">Sony FX5</mark> с{" "}
                            <mark className="codec-param">32-bit float</mark> аудио и
                            расширенного <mark className="video">ProRes RAW</mark>{" "}
                            появилась в <mark className="version">26.5 (2026)</mark>. В{" "}
                            <mark className="version">26.3 (2026)</mark> и ниже медиа с
                            этих камер уйдёт в{" "}
                            <mark className="warning">«Media Offline»</mark>.
                          </li>
                          <li>
                            Расширение <mark className="select">«Generative Extend»</mark>{" "}
                            для интерлейса, произвольных пропорций кадра, частоты{" "}
                            <mark className="video">12–60 fps</mark> и{" "}
                            <mark className="color-space">HDR</mark> появилось в{" "}
                            <mark className="version">26.5 (2026)</mark>. В{" "}
                            <mark className="version">26.3 (2026)</mark> и ниже такие
                            фрагменты не поддерживаются.
                          </li>
                          <li>
                            Слайдер сглаживания в{" "}
                            <mark className="select">«Object Mask»</mark> добавлен в{" "}
                            <mark className="version">26.5 (2026)</mark> и сбросится при
                            открытии в <mark className="version">26.3 (2026)</mark> и
                            ниже.
                          </li>
                        </>
                      )}
                      {isFeatureAffected(26, 3) && (
                        <>
                          <li>
                            Эффект <mark className="plugin">Magnify</mark> и переход{" "}
                            <mark className="plugin">Shape Dissolve</mark> вышли в{" "}
                            <mark className="version">26.3 (2026)</mark>. В{" "}
                            <mark className="version">26.2 (2026)</mark> и ниже они
                            выдадут <mark className="warning">«Missing Effect»</mark>.
                          </li>
                          <li>
                            Восстановление кэша{" "}
                            <mark className="select">«Object Mask»</mark> с сохранением
                            правок добавлено в{" "}
                            <mark className="version">26.3 (2026)</mark>. В версиях{" "}
                            <mark className="version">26.0–26.2 (2026)</mark> кэш маски не
                            восстановится автоматически.
                          </li>
                          <li>
                            Файлы <mark className="video">Canon Cinema RAW Light</mark>{" "}
                            для современных камер <mark className="term">EOS</mark> и
                            новые разрешения <mark className="video">Sony BURANO V3</mark>{" "}
                            появились в <mark className="version">26.3 (2026)</mark>. В{" "}
                            <mark className="version">26.2 (2026)</mark> и ниже такие
                            исходники не прочитаются.
                          </li>
                        </>
                      )}
                      {isFeatureAffected(26, 2) && (
                        <>
                          <li>
                            Эффекты и переходы <mark className="plugin">Film Impact</mark>{" "}
                            — <mark className="plugin">Channel Blur</mark>,{" "}
                            <mark className="plugin">Gradient</mark>,{" "}
                            <mark className="plugin">Noise</mark>,{" "}
                            <mark className="plugin">3D Spinback</mark> и{" "}
                            <mark className="plugin">Slide</mark> — вышли в{" "}
                            <mark className="version">26.2 (2026)</mark>. В{" "}
                            <mark className="version">26.0 (2026)</mark> и ниже они
                            выдадут <mark className="warning">«Missing Effect»</mark> без
                            отдельно установленного стороннего пакета.
                          </li>
                          <li>
                            Режимы краёв <mark className="select">«Sharp»</mark> и{" "}
                            <mark className="select">«Smooth»</mark> для{" "}
                            <mark className="select">«Object Mask»</mark> добавлены в{" "}
                            <mark className="version">26.2 (2026)</mark>. В{" "}
                            <mark className="version">26.0 (2026)</mark> и ниже эти режимы
                            не поддерживаются.
                          </li>
                        </>
                      )}
                      {isFeatureAffected(26, 0) && (
                        <>
                          <li>
                            <mark className="select">«Object Mask»</mark> и переписанные
                            векторные шейп-маски со скруглением углов, режимами наложения
                            и трёхмерным перспективным трекингом{" "}
                            <a href="https://helpx.adobe.com/premiere/desktop/add-video-effects/work-with-masks/mask-tracking-tools.html">
                              появились
                            </a>{" "}
                            в <mark className="version">26.0 (2026)</mark>. В{" "}
                            <mark className="version">25.X (2025)</mark> и ниже сложные
                            маски и трекинг могут сброситься.
                          </li>
                          <li>
                            Перевод десятков эффектов и переходов вроде{" "}
                            <mark className="plugin">Gaussian Blur</mark> и{" "}
                            <mark className="plugin">Cross Dissolve</mark> в статус{" "}
                            <mark className="term">Legacy</mark> произошёл в{" "}
                            <mark className="version">26.0 (2026)</mark>. В{" "}
                            <mark className="version">25.X (2025)</mark> и ниже они могут
                            вызывать конфликты имён.
                          </li>
                          <li>
                            Формат <mark className="video">R3D NE</mark> появились в{" "}
                            <mark className="version">26.0 (2026)</mark>. В{" "}
                            <mark className="version">25.X (2025)</mark> и ниже они не
                            откроются и уйдут в{" "}
                            <mark className="warning">«Media Offline»</mark>.
                          </li>
                        </>
                      )}
                    </ul>
                  </>
                )}
                {hasVisibleItem([25, 6], [25, 5], [25, 2], [25, 0]) && (
                  <>
                    <Divider>25.X (2025)</Divider>
                    <ul>
                      {isFeatureAffected(25, 6) && (
                        <li>
                          Проекты, созданные в{" "}
                          <mark className="version">25.6.0 (2025)</mark> могут некорретно
                          открываться в версиях от{" "}
                          <mark className="version">25.0 (2025)</mark> до{" "}
                          <mark className="version">25.5 (2025)</mark>. Для этого нужно
                          либо обновить саму программу до этой версии, либо выбрать в
                          конвертере понижение до{" "}
                          <mark className="version">24.X (2024)</mark>.{" "}
                          <a href="https://helpx.adobe.com/ru/premiere/desktop/troubleshooting/limitations-and-known-issues/cannot-open-25-6-projects-in-25-x.html">
                            Подробнее...
                          </a>
                        </li>
                      )}
                      {isFeatureAffected(25, 5) && (
                        <li>
                          Начиная с <mark className="version">25.5 (2025)</mark>, эффекты
                          из пакета <mark className="plugin">Film Impact</mark> теперь
                          встроены в стандартный пакет{" "}
                          <mark className="app">Adobe Premiere Pro</mark>. При открытии
                          проекта в <mark className="version">25.4 (2025)</mark> и ниже
                          они выдадут <mark className="warning">«Missing Effect»</mark>,
                          для корректной работы проекта придётся установить пакет эффектов
                          отдельно.
                        </li>
                      )}
                      {isFeatureAffected(25, 2) && (
                        <li>
                          Продление клипов и переходов через{" "}
                          <mark className="select">«Generative Extend»</mark>{" "}
                          <a href="https://helpx.adobe.com/premiere/desktop/edit-projects/edit-with-generative-ai/generative-extend-overview.html">
                            появилось
                          </a>{" "}
                          в <mark className="version">25.2 (2025)</mark>. В{" "}
                          <mark className="version">25.1 (2025)</mark> и ниже такие
                          фрагменты могут вернуться к исходному клипу без сгенерированных
                          кадров и звука.
                        </li>
                      )}
                      {isFeatureAffected(25, 0) && (
                        <li>
                          Аппаратное декодирование <mark className="video">AV1</mark>{" "}
                          появилось в <mark className="version">25.0 (2025)</mark>. В{" "}
                          <mark className="version">24.X (2024)</mark> и ниже таймлайн с
                          таким материалом может тормозить или не открыться.
                        </li>
                      )}
                    </ul>
                  </>
                )}
                {hasVisibleItem([24, 6], [24, 4], [24, 2]) && (
                  <>
                    <Divider>24.X (2024)</Divider>
                    <ul>
                      {isFeatureAffected(24, 6) && (
                        <li>
                          Чтение таймкода <mark className="term">LTC</mark> из
                          аудиодорожки появилось в{" "}
                          <mark className="version">24.6 (2024)</mark> и не будет работать
                          в <mark className="version">24.5 (2024)</mark> и ниже.
                        </li>
                      )}
                      {isFeatureAffected(24, 4) && (
                        <li>
                          Поддержка <mark className="color-space">Apple Log</mark> с
                          автоматическим тонмаппингом и переопределение цветового
                          пространства через{" "}
                          <mark className="select">«Override Media Color Space»</mark>{" "}
                          появились в <mark className="version">24.4 (2024)</mark>. В{" "}
                          <mark className="version">24.3 (2024)</mark> и ниже такие футажи
                          откроются с пересветом и неверным контрастом, если не
                          вмешиваться в настройки цветового пространства.
                        </li>
                      )}
                      {isFeatureAffected(24, 2) && (
                        <>
                          <li>
                            Очистка голоса с помощью{" "}
                            <mark className="plugin">Enhance Speech</mark> в{" "}
                            <mark className="select">«Essential Sound»</mark> появилась в{" "}
                            <mark className="version">24.2 (2024)</mark>. В{" "}
                            <mark className="version">24.1 (2024)</mark> и ниже эффект
                            пропадёт, а звук вернётся к необработанному варианту.
                          </li>
                          <li>
                            Поддержка цветных шрифтов и эмодзи в текстовых слоях появилась
                            в <mark className="version">24.2 (2024)</mark> только для{" "}
                            <mark>macOS</mark>. В{" "}
                            <mark className="version">24.1 (2024)</mark> и ниже такие
                            символы станут чёрно-белыми или пустыми квадратами. На{" "}
                            <mark>Windows</mark> поведение не меняется.
                          </li>
                        </>
                      )}
                    </ul>
                  </>
                )}
                {hasVisibleItem([23, 4], [23, 2], [23, 0]) && (
                  <>
                    <Divider>23.X (2023)</Divider>
                    <ul>
                      {isFeatureAffected(23, 4) && (
                        <li>
                          Текстовый монтаж по транскрипции секвенции{" "}
                          <mark className="select">«Text-Based Editing»</mark> появился в{" "}
                          <mark className="version">23.4 (2023)</mark>. В{" "}
                          <mark className="version">23.3 (2023)</mark> и ниже пропадёт
                          редактируемая привязка транскрипта к склейкам.
                        </li>
                      )}
                      {isFeatureAffected(23, 2) && (
                        <li>
                          Функция <mark className="select">«Automatic Tone Mapping»</mark>{" "}
                          для футажей в <mark className="color-space">Log</mark>,{" "}
                          <mark className="color-space">HLG</mark> и{" "}
                          <mark className="color-space">HDR</mark> на таймлайне с цветовым
                          пространством <mark className="color-space">Rec.709</mark>{" "}
                          появилась в <mark className="version">23.2 (2023)</mark>. В{" "}
                          <mark className="version">23.1 (2023)</mark> и ниже все такие
                          клипы станут пересвеченными или искажёнными по цвету, если не
                          вмешиваться в настройки цветового пространства.
                        </li>
                      )}
                      {isFeatureAffected(23, 0) && (
                        <>
                          <li>
                            Новые свойства графики вроде внутренней, внешней и
                            центрированной обводки и пакетного редактирования титров
                            появились в <mark className="version">23.0 (2023)</mark>. В{" "}
                            <mark className="version">22.X (2022)</mark> и ниже они не
                            поддерживаются.
                          </li>
                          <li>
                            Поддержка камер <mark className="video">ARRI ALEXA 35</mark>{" "}
                            появилась в <mark className="version">23.0 (2023)</mark>. В{" "}
                            <mark className="version">22.X (2022)</mark> и ниже исходники{" "}
                            <mark className="video">ALEXA 35</mark> уйдут в{" "}
                            <mark className="warning">«Media Offline»</mark>.
                          </li>
                        </>
                      )}
                    </ul>
                  </>
                )}
                {hasVisibleItem([22, 6], [22, 5], [22, 2], [22, 0]) && (
                  <>
                    <Divider>22.X (2022)</Divider>
                    <ul>
                      {isFeatureAffected(22, 6) && (
                        <li>
                          Маска заливки текста и шейпов{" "}
                          <mark className="select">«Mask-only Fill»</mark> без
                          затрагивания обводки и тени появилась в{" "}
                          <mark className="version">22.6 (2022)</mark> и сбросится в{" "}
                          <mark className="version">15.X (2021)</mark> и ниже.
                        </li>
                      )}
                      {isFeatureAffected(22, 5) && (
                        <li>
                          Градиенты для обводок и теней в графике появились в{" "}
                          <mark className="version">22.5 (2022)</mark> и не отобразятся в{" "}
                          <mark className="version">15.X (2021)</mark> и ниже.
                        </li>
                      )}
                      {isFeatureAffected(22, 2) && (
                        <li>
                          Инструмент <mark className="select">«Remix»</mark> для изменения
                          длительности музыки появился в{" "}
                          <mark className="version">22.2 (2022)</mark>. В{" "}
                          <mark className="version">22.1 (2022)</mark> и ниже аудиоклип
                          может вернуться к исходной длине.
                        </li>
                      )}
                      {isFeatureAffected(22, 0) && (
                        <li>
                          Переработанное управление цветом для{" "}
                          <mark className="video">10-bit 4:2:2 H.264/HEVC</mark> и{" "}
                          <mark className="color-space">HDR</mark> появилось в{" "}
                          <mark className="version">22.0 (2022)</mark>. В{" "}
                          <mark className="version">15.X (2021)</mark> и ниже цвет таких
                          исходников может отображаться со сдвигом гаммы или клиппингом.
                        </li>
                      )}
                    </ul>
                  </>
                )}
                {hasVisibleItem([15, 4], [15, 0]) && (
                  <>
                    <Divider>15.X (2021)</Divider>
                    <ul>
                      {isFeatureAffected(15, 4) && (
                        <li>
                          Транскрибация речи{" "}
                          <mark className="select">«Speech to Text»</mark> появилась в{" "}
                          <mark className="version">15.4 (2021)</mark> и отсутствует в{" "}
                          <mark className="version">14.X (2020)</mark> и ниже.
                        </li>
                      )}
                      {isFeatureAffected(15, 0) && (
                        <>
                          <li>
                            Рабочий процесс субтитров{" "}
                            <mark className="select">«Captions»</mark> был{" "}
                            <a href="https://helpx.adobe.com/premiere/desktop/add-text-images/insert-captions/create-captions.html">
                              переработан
                            </a>{" "}
                            в <mark className="version">15.0 (2021)</mark> с переходом на
                            отдельную дорожку субтитров поверх видео, тогда как до{" "}
                            <mark className="version">14.X (2020)</mark> использовался{" "}
                            старый формат. При откате в{" "}
                            <mark className="version">14.X (2020)</mark> и ниже субтитры
                            могут пропасть. Чтобы их не потерять — заранее экспортируйте{" "}
                            <mark className="file">SRT</mark> из панели{" "}
                            <mark className="select">«Text»</mark>.
                          </li>
                          <li>
                            Замена медиа внутри шаблонов{" "}
                            <mark className="file">MOGRT</mark> через{" "}
                            <mark className="select">«Media Replacement»</mark> появилась
                            в <mark className="version">15.0 (2021)</mark>. В{" "}
                            <mark className="version">14.X (2020)</mark> и ниже шаблон
                            может работать некорректно без функционала замены
                            плейсхолдеров.
                          </li>
                        </>
                      )}
                    </ul>
                  </>
                )}
                {hasVisibleItem([14, 4], [14, 1], [14, 0]) && (
                  <>
                    <Divider>14.X (2020)</Divider>
                    <ul>
                      {isFeatureAffected(14, 4) && (
                        <li>
                          Импорт <mark className="video">Apple ProRes RAW</mark> появился
                          в <mark className="version">14.4 (2020)</mark>. В{" "}
                          <mark className="version">13.X (CC 2019)</mark> и ниже файлы{" "}
                          <mark className="video">ProRes RAW</mark> уйдут в{" "}
                          <mark className="warning">«Media Offline»</mark>.
                        </li>
                      )}
                      {isFeatureAffected(14, 1) && (
                        <li>
                          Архитектура мультипроектов{" "}
                          <mark className="select">«Productions»</mark> с перекрёстными
                          ссылками между <mark className="file">PRPROJ</mark>{" "}
                          <a href="https://helpx.adobe.com/premiere/desktop/collaborate-with-others/collaborate-using-team-projects/when-to-use-team-projects-and-when-to-use-productions.html">
                            появилась
                          </a>{" "}
                          в <mark className="version">14.1 (2020)</mark>. При открытии
                          файла из <mark className="select">«Production»</mark> в{" "}
                          <mark className="version">14.0 (2020)</mark> и ниже ссылки на
                          соседние проекты окажутся сломанными.
                        </li>
                      )}
                      {isFeatureAffected(14, 0) && (
                        <>
                          <li>
                            Автоматическое кадрирование{" "}
                            <mark className="plugin">Auto Reframe</mark>{" "}
                            <a href="https://helpx.adobe.com/premiere/desktop/add-video-effects/commonly-used-effects/add-auto-reframe-effect-to-a-sequence.html">
                              появилось
                            </a>{" "}
                            в <mark className="version">14.0 (2020)</mark>. В{" "}
                            <mark className="version">13.X (CC 2019)</mark> и ниже оно
                            выдаст <mark className="warning">«Missing Effect»</mark>.
                          </li>
                          <li>
                            Потолок ускорения{" "}
                            <mark className="select">«Time Remapping»</mark> до{" "}
                            <mark className="term">20 000%</mark> и экспорт с метаданными{" "}
                            <mark className="color-space">HDR10</mark> появились в{" "}
                            <mark className="version">14.0 (2020)</mark>. В{" "}
                            <mark className="version">13.X (CC 2019)</mark> и ниже
                            ускорения выше старого лимита обрежутся или сбросятся.
                          </li>
                        </>
                      )}
                    </ul>
                  </>
                )}
                {hasVisibleItem([13, 1], [13, 0]) && (
                  <>
                    <Divider>13.X (CC 2019)</Divider>
                    <ul>
                      {isFeatureAffected(13, 1) && (
                        <li>
                          Раскладка <mark className="select">«Freeform View»</mark>,
                          направляющие и линейки в{" "}
                          <mark className="select">«Program Monitor»</mark> появились в{" "}
                          <mark className="version">13.1 (CC 2019)</mark> и игнорируются в{" "}
                          <mark className="version">12.X (CC 2018)</mark> и ниже.
                        </li>
                      )}
                      {isFeatureAffected(13, 0) && (
                        <>
                          <li>
                            Выборочные кривые <mark className="select">«Hue vs Sat»</mark>
                            , <mark className="select">«Hue vs Hue»</mark>,{" "}
                            <mark className="select">«Hue vs Luma»</mark>,{" "}
                            <mark className="select">«Luma vs Sat»</mark>,{" "}
                            <mark className="select">«Sat vs Sat»</mark> и множественные
                            экземпляры <mark className="plugin">Lumetri Color</mark>{" "}
                            появились в <mark className="version">13.0 (CC 2019)</mark>. В{" "}
                            <mark className="version">12.X (CC 2018)</mark> и ниже эта
                            коррекция пропадёт.
                          </li>
                          <li>
                            Интеллектуальная очистка звука{" "}
                            <mark className="plugin">DeNoise</mark> и{" "}
                            <mark className="plugin">DeReverb</mark> в{" "}
                            <mark className="select">«Essential Sound»</mark>,{" "}
                            <mark className="select">«Display Color Management»</mark> и{" "}
                            <mark className="file">MOGRT</mark> с поддержкой data-driven
                            анимации появились в{" "}
                            <mark className="version">13.0 (CC 2019)</mark>. В{" "}
                            <mark className="version">12.X (CC 2018)</mark> и ниже эти
                            возможности не поддерживаются.
                          </li>
                        </>
                      )}
                    </ul>
                  </>
                )}
                {hasVisibleItem([12, 1], [12, 0]) && (
                  <>
                    <Divider>12.X (CC 2018)</Divider>
                    <ul>
                      {isFeatureAffected(12, 1) && (
                        <li>
                          Инструмент <mark className="select">«Color Match»</mark> и
                          перенастройка приглушения музыки через{" "}
                          <mark className="select">«Auto-Ducking»</mark> из{" "}
                          <mark className="version">12.1 (CC 2018)</mark> отсутствуют в{" "}
                          <mark className="version">11.X (CC 2017)</mark>, а видео формата{" "}
                          <mark className="video">Sony X-OCN</mark> и{" "}
                          <mark className="video">Canon Cinema RAW Light</mark> не
                          откроются и уйдут в{" "}
                          <mark className="warning">«Media Offline»</mark>.
                        </li>
                      )}
                      {isFeatureAffected(12, 0) && (
                        <li>
                          Адаптивный тайминг и позиционирование{" "}
                          <mark className="select">«Responsive Design»</mark> в{" "}
                          <mark className="select">«Essential Graphics»</mark>, эффекты{" "}
                          <mark className="plugin">Immersive Video VR 360</mark> и{" "}
                          <mark className="select">«Ambisonics Audio»</mark> появились в{" "}
                          <mark className="version">12.0 (CC 2018)</mark>. В{" "}
                          <mark className="version">11.X (CC 2017)</mark> эти возможности
                          отсутствуют.
                        </li>
                      )}
                    </ul>
                  </>
                )}
                {hasVisibleItem([11, 1], [11, 0]) && (
                  <>
                    <Divider>11.X (CC 2017)</Divider>
                    <ul>
                      <li>
                        Движок <mark className="plugin">Essential Graphics</mark>, формат{" "}
                        <mark className="file">MOGRT</mark> и панель{" "}
                        <mark className="select">«Essential Sound»</mark> появились только
                        в обновлении <mark className="version">11.1 (CC 2017.1)</mark>. В
                        <mark className="version">11.0 (CC 2017)</mark> работают
                        исключительно старые титры{" "}
                        <mark className="term">Legacy Title</mark>, поэтому любые титры и
                        плашки, созданные современными инструментами, нужно заранее
                        отрендерить как видео с альфа-каналом.
                      </li>
                    </ul>
                  </>
                )}
              </div>
            </div>
          </RemoveScroll>
        </Modal>
      </div>
      {targetVersion && (
        <Addition type="warning">
          Ознакомьтесь со{" "}
          <button
            type="button"
            onClick={openIssuesModal}
          >
            списком нюансов
          </button>{" "}
          при открытии проекта в более старой версии{" "}
          <mark className="app">Adobe Premiere Pro</mark>.
        </Addition>
      )}
    </>
  );
};

export default PrprojDowngradeConverter;
